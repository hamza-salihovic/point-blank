import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import {
  gameErrorSchema,
  gameMatchEndedSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameStateSchema,
  type GameErrorCode,
  type GameErrorPayload,
  type GameMatchEndedPayload,
  type GamePlayerDisconnectedPayload,
  type GamePlayerReconnectedPayload,
  type GameShootPayload,
  type GameState,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { GameRuleError, MATCH_ENGINE, type MatchEngine, type RunningMatch } from "./match-engine";
import { getPlayerId } from "./player-id";
import { RECONNECT_GRACE_MS } from "./reconnect-grace";
import { ROUND_BREAK_MS } from "./round-break";

const MAX_PLAYERS_PER_ROOM = 2;

// Socket.IO room for a lobby room. Every socket also sits in a private Socket.IO room named
// after its id; ids never contain ":", so a player-chosen roomId can't address another socket.
function channel(roomId: string): string {
  return `lobby:${roomId}`;
}

@Injectable()
export class GameService implements OnModuleDestroy {
  private readonly logger = new Logger(GameService.name);
  private server!: Server;
  // roomId → seats in join order, each player id → the socket holding the seat.
  // A user's other tabs share the player id but hold no seat.
  private rooms = new Map<string, Map<string, string>>();
  private matches = new Map<string, GameState>(); // roomId → running match, as last published
  // roomId → the engine's object for that match, hidden state included; dropping it ends the match
  private engineMatches = new Map<string, RunningMatch>();
  private roundBreaks = new Map<string, NodeJS.Timeout>(); // roomId → pending next round
  // userId → the paused match's room and its deadline, while that seat's socket is gone.
  // A user holds at most one seat, so this is also how a new socket finds its match.
  private awaitingReconnect = new Map<
    string,
    { roomId: string; timer: NodeJS.Timeout; announcement: GamePlayerDisconnectedPayload }
  >();
  // userId → the latest socket of that user that connected while the user held a seat. If the
  // seat's socket drops mid-match, this one takes over: the client may have reconnected
  // before the server noticed the old connection was dead. An entry lives only while its
  // user holds the seat and that socket is connected; losing either removes it.
  private standIns = new Map<string, string>();

  constructor(
    @Inject(MATCH_ENGINE) private readonly engine: MatchEngine,
    @Inject(ROUND_BREAK_MS) private readonly roundBreakMs: number,
    @Inject(RECONNECT_GRACE_MS) private readonly reconnectGraceMs: number,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.roundBreaks.values()) {
      clearTimeout(timer);
    }
    this.roundBreaks.clear();
    for (const { timer } of this.awaitingReconnect.values()) {
      clearTimeout(timer);
    }
    this.awaitingReconnect.clear();
  }

  setServer(server: Server): void {
    this.server = server;
  }

  createRoom(client: Socket, roomId: string): void {
    if (this.rooms.has(roomId)) {
      this.emitError(client, "Room already exists");
      return;
    }

    const refusal = this.seatRefusal(client);
    if (refusal) {
      this.emitError(client, refusal);
      return;
    }

    client.join(channel(roomId));
    this.rooms.set(roomId, new Map([[getPlayerId(client), client.id]]));
    this.standIns.delete(getPlayerId(client));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_created", payload);
    this.broadcastPlayers(roomId);
  }

  joinRoom(client: Socket, roomId: string): void {
    const players = this.rooms.get(roomId);
    if (!players) {
      this.emitError(client, "Room does not exist");
      return;
    }

    const refusal = this.seatRefusal(client, players);
    if (refusal) {
      this.emitError(client, refusal);
      return;
    }

    client.join(channel(roomId));
    players.set(getPlayerId(client), client.id);
    this.standIns.delete(getPlayerId(client));
    this.broadcastPlayers(roomId);

    if (players.size === MAX_PLAYERS_PER_ROOM) {
      this.startMatch(roomId, players);
    }
  }

  leaveRoom(client: Socket, roomId: string): void {
    if (this.seatOf(client) !== roomId) {
      this.emitError(client, "You are not in this room");
      return;
    }

    // Leave the channel first: the socket is still connected, unlike on a disconnect,
    // and must not hear the room_updated or match_ended that vacating the seat sends
    client.leave(channel(roomId));
    this.vacateSeat(roomId, getPlayerId(client));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_left", payload);
  }

  // Only the socket holding a seat in the match's room may shoot; the engine decides the rest
  shoot(client: Socket, { matchId, target }: GameShootPayload): void {
    const roomId = this.seatOf(client);
    const match = roomId ? this.matches.get(roomId) : undefined;
    const engineMatch = roomId ? this.engineMatches.get(roomId) : undefined;
    if (!roomId || !engineMatch || match?.matchId !== matchId) {
      this.emitGameError(client, "ACTOR_NOT_IN_MATCH", "You are not in this match");
      return;
    }
    if (this.isPaused(roomId)) {
      this.emitGameError(
        client,
        "MATCH_PAUSED",
        "The match is paused until the other player reconnects",
      );
      return;
    }

    let state: GameState;
    try {
      state = engineMatch.shoot(getPlayerId(client), target);
    } catch (error) {
      if (error instanceof GameRuleError) {
        this.emitGameError(client, error.code, error.message);
        return;
      }
      throw error;
    }
    this.publishState(roomId, state);

    // The engine names the winners; the gateway only acts on them
    if (state.matchWinnerUserId) {
      this.announceMatchEnd(roomId, {
        matchId,
        winnerUserId: state.matchWinnerUserId,
        reason: "completed",
      });
      this.closeRoom(roomId);
    } else if (state.roundWinnerUserId) {
      this.scheduleNextRound(roomId, matchId, engineMatch);
    }
  }

  // A new socket of a user whose seat is waiting takes it back. A socket connecting while its
  // user still holds a seat becomes that seat's stand-in. A tab open before either doesn't count.
  handleConnection(client: Socket): void {
    const playerId = getPlayerId(client);
    const awaiting = this.awaitingReconnect.get(playerId);
    const match = awaiting && this.matches.get(awaiting.roomId);
    if (awaiting && match) {
      clearTimeout(awaiting.timer);
      this.awaitingReconnect.delete(playerId);
      this.resumeSeat(client, awaiting.roomId, match);
    } else if (this.hasSeat(playerId)) {
      this.standIns.set(playerId, client.id);
    }
  }

  // A lost connection mid-match keeps the seat for the grace period (#25);
  // anywhere else the seat is freed at once
  handleDisconnect(client: Socket): void {
    const playerId = getPlayerId(client);
    if (this.standIns.get(playerId) === client.id) {
      this.standIns.delete(playerId);
    }
    const roomId = this.seatOf(client);
    if (!roomId) {
      return;
    }
    const match = this.matches.get(roomId);
    const standIn = this.server.sockets.sockets.get(this.standIns.get(playerId) ?? "");
    if (match && standIn?.connected) {
      this.resumeSeat(standIn, roomId, match);
    } else if (match) {
      this.startGracePeriod(roomId, playerId);
    } else {
      this.vacateSeat(roomId, playerId);
    }
  }

  // The room where this socket holds its user's seat. Only the tab holding the seat counts:
  // another tab of the same user can neither leave nor give it up by closing.
  private seatOf(client: Socket): string | undefined {
    const playerId = getPlayerId(client);
    for (const [roomId, players] of this.rooms) {
      if (players.get(playerId) === client.id) {
        return roomId;
      }
    }
    return undefined;
  }

  // Seats `client` for its user in roomId's running match: it gets the match as it is now and
  // who else is away, and the room hears that the match goes on
  private resumeSeat(client: Socket, roomId: string, match: GameState): void {
    const playerId = getPlayerId(client);
    this.rooms.get(roomId)?.set(playerId, client.id);
    this.standIns.delete(playerId);
    client.join(channel(roomId));
    client.emit("game:state_update", match);
    // A socket that is new to the room missed who else is away, and until when
    for (const other of this.awaitingReconnect.values()) {
      if (other.roomId === roomId) {
        client.emit("game:player_disconnected", other.announcement);
      }
    }

    const payload: GamePlayerReconnectedPayload = { matchId: match.matchId, userId: playerId };
    this.server
      .to(channel(roomId))
      .emit("game:player_reconnected", gamePlayerReconnectedSchema.parse(payload));
    this.logger.log(`Room ${roomId}: ${playerId} is back on socket ${client.id}`);
  }

  private startGracePeriod(roomId: string, playerId: string): void {
    const timer = setTimeout(() => {
      this.awaitingReconnect.delete(playerId);
      // No Nest handler around a timer, so nothing may be thrown out of it
      try {
        this.vacateSeat(roomId, playerId);
      } catch (error) {
        this.logger.error(`Room ${roomId}: forfeit of ${playerId} failed`, error);
      }
    }, this.reconnectGraceMs);
    const announcement = gamePlayerDisconnectedSchema.parse({
      matchId: this.matches.get(roomId)!.matchId,
      userId: playerId,
      deadline: new Date(Date.now() + this.reconnectGraceMs).toISOString(),
    } satisfies GamePlayerDisconnectedPayload);
    this.awaitingReconnect.set(playerId, { roomId, timer, announcement });
    this.server.to(channel(roomId)).emit("game:player_disconnected", announcement);
    this.logger.log(`Room ${roomId}: waiting for ${playerId} to reconnect`);
  }

  private isPaused(roomId: string): boolean {
    for (const awaiting of this.awaitingReconnect.values()) {
      if (awaiting.roomId === roomId) {
        return true;
      }
    }
    return false;
  }

  // Frees a seat, whether its player left or lost the connection. Takes no socket, and does
  // nothing when the seat is already free, so a later caller holding only ids can use it.
  private vacateSeat(roomId: string, playerId: string): void {
    const players = this.rooms.get(roomId);
    if (!players?.delete(playerId)) {
      return;
    }
    this.standIns.delete(playerId);
    this.logger.log(`Removed player ${playerId} from room ${roomId}`);

    // a running match ends by forfeit and closes the room;
    // otherwise delete the room if empty
    if (this.matches.has(roomId)) {
      this.forfeitMatch(roomId, playerId);
    } else if (players.size === 0) {
      this.rooms.delete(roomId);
    } else {
      this.broadcastPlayers(roomId);
    }
  }

  // Whether the user holds a seat anywhere, whichever socket holds it
  private hasSeat(playerId: string): boolean {
    for (const room of this.rooms.values()) {
      if (room.has(playerId)) {
        return true;
      }
    }
    return false;
  }

  // Returns why this client may not take a seat, or null if it may.
  // `players` is the target room's seats when joining; undefined when creating.
  private seatRefusal(
    client: Socket,
    players?: Map<string, string>,
  ): string | null {
    if (this.hasSeat(getPlayerId(client))) {
      return "You are already in a room";
    }
    if (players && players.size >= MAX_PLAYERS_PER_ROOM) {
      return "Room is full";
    }
    return null;
  }

  private startMatch(roomId: string, players: Map<string, string>): void {
    const match = this.engine.createMatch(Array.from(players.keys()) as [string, string]);
    this.engineMatches.set(roomId, match);
    this.logger.log(`Match ${match.state.matchId} started in room ${roomId}`);
    this.publishState(roomId, match.state);
  }

  private publishState(roomId: string, state: GameState): void {
    // Parsed on the way out: whatever the engine keeps beyond the public contract
    // (the hidden shell order) is stripped, and a malformed state is never sent
    const publicState = gameStateSchema.parse(state);
    this.matches.set(roomId, publicState);
    this.server.to(channel(roomId)).emit("game:state_update", publicState);
  }

  // The break gives the clients time to show who won the round
  private scheduleNextRound(roomId: string, matchId: string, engineMatch: RunningMatch): void {
    const timer = setTimeout(() => {
      this.roundBreaks.delete(roomId);
      // No Nest handler around a timer: an engine error here would crash the server,
      // so the match stops and the room closes instead
      try {
        this.publishState(roomId, engineMatch.startNextRound());
      } catch (error) {
        this.logger.error(`Match ${matchId} in room ${roomId}: next round failed`, error);
        this.emitGameError(
          this.server.to(channel(roomId)),
          "MATCH_ABORTED",
          "The match was stopped by a server error",
        );
        this.closeRoom(roomId);
      }
    }, this.roundBreakMs);
    this.roundBreaks.set(roomId, timer);
  }

  // A player left mid-match: the other player wins by forfeit.
  private forfeitMatch(roomId: string, leaverId: string): void {
    const match = this.matches.get(roomId);
    if (!match) {
      return;
    }

    const winner = match.players.find((p) => p.userId !== leaverId);
    if (winner) {
      this.announceMatchEnd(roomId, {
        matchId: match.matchId,
        winnerUserId: winner.userId,
        reason: "forfeit",
      });
    }
    this.closeRoom(roomId);
  }

  private announceMatchEnd(roomId: string, payload: GameMatchEndedPayload): void {
    this.server
      .to(channel(roomId))
      .emit("game:match_ended", gameMatchEndedSchema.parse(payload));
    this.logger.log(
      `Match ${payload.matchId} in room ${roomId}: ${payload.winnerUserId} wins (${payload.reason})`,
    );
  }

  // A finished match closes its room: everyone left in it is unseated and may create or join another.
  private closeRoom(roomId: string): void {
    // A next round still pending (forfeit during the break) must never start,
    // and no grace period of this room may forfeit anything later
    clearTimeout(this.roundBreaks.get(roomId));
    this.roundBreaks.delete(roomId);
    for (const [playerId, awaiting] of this.awaitingReconnect) {
      if (awaiting.roomId === roomId) {
        clearTimeout(awaiting.timer);
        this.awaitingReconnect.delete(playerId);
      }
    }
    // Whoever is still seated loses the seat here, and with it any stand-in
    for (const playerId of this.rooms.get(roomId)?.keys() ?? []) {
      this.standIns.delete(playerId);
    }
    this.server.in(channel(roomId)).socketsLeave(channel(roomId));
    this.rooms.delete(roomId);
    this.matches.delete(roomId);
    this.engineMatches.delete(roomId);
    this.logger.log(`Room ${roomId} closed`);
  }

  private broadcastPlayers(roomId: string): void {
    const payload: LobbyRoomUpdatedPayload = {
      roomId,
      players: Array.from(this.rooms.get(roomId)?.keys() ?? []),
    };
    this.server.to(channel(roomId)).emit("lobby:room_updated", payload);
  }

  // `to` is the sender, except when a whole room's match stops (scheduleNextRound)
  private emitGameError(to: Pick<Socket, "emit">, code: GameErrorCode, message: string): void {
    const payload: GameErrorPayload = { code, message };
    to.emit("game:error", gameErrorSchema.parse(payload));
  }

  private emitError(client: Socket, message: string): void {
    const payload: LobbyErrorPayload = { message };
    client.emit("lobby:error", payload);
  }
}
