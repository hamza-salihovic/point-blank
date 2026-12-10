import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import {
  gameErrorSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  makeBotId,
  type BotDifficulty,
  type GameErrorCode,
  type GameErrorPayload,
  type GamePlayerDisconnectedPayload,
  type GamePlayerReconnectedPayload,
  type GameShootPayload,
  type GameSnapshotPayload,
  type GameUpdate,
  type GameUpdatesPayload,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
  type ShotTarget,
  type UserId,
} from "@pointblank/shared";
import { randomBytes, randomUUID } from "node:crypto";
import { Server, Socket } from "socket.io";
import type { BotSession } from "./ai";
import { GameEngine, type ActionError, type Roster } from "./engine";
import {
  BOT_FACTORY,
  DEALER_FACTORY,
  type BotFactory,
  type DealerFactory,
} from "./game.tokens";
import { getPlayerId } from "./player-id";
import { RECONNECT_GRACE_MS } from "./reconnect-grace";

const MAX_PLAYERS_PER_ROOM = 2;
const BOT_SOCKET_ID = "bot";

const ACTION_ERROR_MAP: Readonly<Record<ActionError, { code: GameErrorCode; message: string }>> = {
  not_your_turn: { code: "NOT_YOUR_TURN", message: "Not your turn" },
  not_in_match: { code: "ACTOR_NOT_IN_MATCH", message: "You are not in this match" },
  match_over: { code: "MATCH_ENDED", message: "The match is over" },
};

type ActiveMatch = {
  matchId: string;
  engine: GameEngine;
  bot?: BotSession;
};

// Socket.IO room for a lobby room. Every socket also sits in a private Socket.IO room named
// after its id; ids never contain ":", so a player-chosen roomId can't address another socket.
function channel(roomId: string): string {
  return `lobby:${roomId}`;
}

@Injectable()
export class GameService implements OnModuleDestroy {
  private readonly logger = new Logger(GameService.name);
  private server!: Server;
  // roomId -> seats in join order, each player id -> the socket holding the seat,
  // or BOT_SOCKET_ID for an AI seat. A user's other tabs share the user id but hold no seat;
  // the same bot id (e.g. "bot:normal") may hold a seat in several rooms at once.
  private rooms = new Map<string, Map<string, string>>();
  // roomId -> the match id and engine instance (hidden state included); dropping it ends the match.
  private matches = new Map<string, ActiveMatch>();
  // userId -> the paused match's room and its deadline, while that seat's socket is gone.
  // A user holds at most one seat, so this is also how a new socket finds its match.
  private awaitingReconnect = new Map<
    string,
    { roomId: string; timer: NodeJS.Timeout; announcement: GamePlayerDisconnectedPayload }
  >();
  // userId -> the latest socket of that user that connected while the user held a seat. If the
  // seat's socket drops mid-match, this one takes over: the client may have reconnected
  // before the server noticed the old connection was dead. An entry lives only while its
  // user holds the seat and that socket is connected; losing either removes it.
  private standIns = new Map<string, string>();

  constructor(
    @Inject(DEALER_FACTORY) private readonly dealerFactory: DealerFactory,
    @Inject(BOT_FACTORY) private readonly botFactory: BotFactory,
    @Inject(RECONNECT_GRACE_MS) private readonly reconnectGraceMs: number,
  ) {}

  onModuleDestroy(): void {
    for (const { timer } of this.awaitingReconnect.values()) {
      clearTimeout(timer);
    }
    this.awaitingReconnect.clear();
    for (const active of this.matches.values()) {
      active.bot?.dispose();
    }
    // Clear room/match state so subsequent socket disconnects during shutdown
    // cannot arm new reconnect grace timers after destroy.
    this.matches.clear();
    this.rooms.clear();
    this.standIns.clear();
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
    // and must not hear the room_updated or match_end that vacating the seat sends
    client.leave(channel(roomId));
    this.vacateSeat(roomId, getPlayerId(client));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_left", payload);
  }

  playBot(client: Socket, difficulty: BotDifficulty): void {
    const refusal = this.seatRefusal(client);
    if (refusal) {
      this.emitError(client, refusal);
      return;
    }

    const roomId = this.generateBotRoomId();
    const humanId = getPlayerId(client);
    const players = new Map<string, string>([
      [humanId, client.id],
      [makeBotId(difficulty), BOT_SOCKET_ID],
    ]);

    client.join(channel(roomId));
    this.rooms.set(roomId, players);
    this.standIns.delete(humanId);

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_created", payload);
    this.broadcastPlayers(roomId);
    this.startMatch(roomId, players, difficulty);
  }

  // Only the socket holding a seat in the match's room may shoot; the engine decides the rest
  shoot(client: Socket, { matchId, target }: GameShootPayload): void {
    const roomId = this.seatOf(client);
    const active = roomId ? this.matches.get(roomId) : undefined;
    if (!roomId || !active || active.matchId !== matchId) {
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

    let payload: GameUpdatesPayload;
    try {
      const result = active.engine.shoot(getPlayerId(client), target);
      if (!result.ok) {
        const refusal = ACTION_ERROR_MAP[result.error];
        this.emitGameError(client, refusal.code, refusal.message);
        return;
      }
      payload = this.parseUpdates(matchId, result.updates);
    } catch (error) {
      this.logger.error(`Match ${matchId} in room ${roomId}: shot failed`, error);
      this.abortActiveMatch(roomId, active);
      return;
    }

    this.broadcastUpdates(roomId, active, payload);
  }

  // A new socket of a user whose seat is waiting takes it back. A socket connecting while its
  // user still holds a seat becomes that seat's stand-in. A tab open before either doesn't count.
  handleConnection(client: Socket): void {
    const playerId = getPlayerId(client);
    const awaiting = this.awaitingReconnect.get(playerId);
    const active = awaiting && this.matches.get(awaiting.roomId);
    if (awaiting && active) {
      clearTimeout(awaiting.timer);
      this.awaitingReconnect.delete(playerId);
      try {
        this.resumeSeat(client, awaiting.roomId, active);
      } catch (error) {
        this.logger.error(
          `Room ${awaiting.roomId}: reconnect handling for ${playerId} failed`,
          error,
        );
        this.abortActiveMatch(awaiting.roomId, active);
      }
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
    const active = this.matches.get(roomId);
    const standIn = this.server.sockets.sockets.get(this.standIns.get(playerId) ?? "");
    if (active && standIn?.connected) {
      try {
        this.resumeSeat(standIn, roomId, active);
      } catch (error) {
        this.logger.error(`Room ${roomId}: stand-in resume for ${playerId} failed`, error);
        this.abortActiveMatch(roomId, active);
      }
    } else if (active) {
      this.startGracePeriod(roomId, playerId, active.matchId);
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

  // Seats `client` for its user in roomId's running match: it gets a snapshot of the match and
  // who else is away, and the room hears that the match goes on
  private resumeSeat(client: Socket, roomId: string, active: ActiveMatch): void {
    const playerId = getPlayerId(client);
    this.rooms.get(roomId)?.set(playerId, client.id);
    this.standIns.delete(playerId);
    client.join(channel(roomId));
    const snapshotPayload = gameSnapshotSchema.parse({
      matchId: active.matchId,
      snapshot: active.engine.snapshot(),
    } satisfies GameSnapshotPayload);
    client.emit("game:snapshot", snapshotPayload);
    // A socket that is new to the room missed who else is away, and until when
    for (const other of this.awaitingReconnect.values()) {
      if (other.roomId === roomId) {
        client.emit("game:player_disconnected", other.announcement);
      }
    }

    const payload: GamePlayerReconnectedPayload = { matchId: active.matchId, userId: playerId };
    this.server
      .to(channel(roomId))
      .emit("game:player_reconnected", gamePlayerReconnectedSchema.parse(payload));
    this.logger.log(`Room ${roomId}: ${playerId} is back on socket ${client.id}`);
    // Intentional no-op on the stand-in takeover path, where the bot was never paused
    active.bot?.resume();
  }

  private startGracePeriod(roomId: string, playerId: string, matchId: string): void {
    const announcement = gamePlayerDisconnectedSchema.parse({
      matchId,
      userId: playerId,
      deadline: new Date(Date.now() + this.reconnectGraceMs).toISOString(),
    } satisfies GamePlayerDisconnectedPayload);
    const timer = setTimeout(() => {
      this.awaitingReconnect.delete(playerId);
      // No Nest handler around a timer, so nothing may be thrown out of it
      try {
        this.vacateSeat(roomId, playerId);
      } catch (error) {
        this.logger.error(`Room ${roomId}: forfeit of ${playerId} failed`, error);
      }
    }, this.reconnectGraceMs);
    this.awaitingReconnect.set(playerId, { roomId, timer, announcement });
    this.matches.get(roomId)?.bot?.pause();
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

  // Whether the user holds a seat anywhere, whichever socket holds it.
  // Human user IDs only: a bot ID may sit in multiple rooms concurrently.
  private hasSeat(userId: UserId): boolean {
    for (const room of this.rooms.values()) {
      if (room.has(userId)) {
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

  private botShoot(roomId: string, active: ActiveMatch, target: ShotTarget): void {
    if (this.matches.get(roomId) !== active || !active.bot) {
      return;
    }
    if (this.isPaused(roomId)) {
      this.logger.warn(`Match ${active.matchId} in room ${roomId}: bot attempted to shoot while paused`);
      return;
    }

    let payload: GameUpdatesPayload;
    try {
      const result = active.engine.shoot(active.bot.botId, target);
      if (!result.ok) {
        throw new Error(`Bot shot rejected by engine: ${result.error}`);
      }
      payload = this.parseUpdates(active.matchId, result.updates);
    } catch (error) {
      this.logger.error(`Match ${active.matchId} in room ${roomId}: bot shot failed`, error);
      this.abortActiveMatch(roomId, active);
      return;
    }

    this.broadcastUpdates(roomId, active, payload);
  }

  private handleBotError(roomId: string, active: ActiveMatch, error: unknown): void {
    this.logger.error(`Match ${active.matchId} in room ${roomId}: bot failed`, error);
    if (this.matches.get(roomId) === active) {
      this.abortActiveMatch(roomId, active);
    }
  }

  private parseUpdates(matchId: string, updates: readonly GameUpdate[]): GameUpdatesPayload {
    return gameUpdatesSchema.parse({ matchId, updates } satisfies GameUpdatesPayload);
  }

  private broadcastUpdates(
    roomId: string,
    active: ActiveMatch,
    payload: GameUpdatesPayload,
  ): void {
    const ended = payload.updates.at(-1)?.type === "match_end";
    try {
      this.server.to(channel(roomId)).emit("game:updates", payload);
    } finally {
      if (ended) {
        this.closeRoom(roomId);
      }
    }
    if (!ended) {
      active.bot?.receive(payload.updates);
    }
  }

  private generateBotRoomId(): string {
    let roomId: string;
    do {
      // "bot-" + 12 hex chars = 16 chars (within roomIdSchema max 20)
      roomId = `bot-${randomBytes(6).toString("hex")}`;
    } while (this.rooms.has(roomId));
    return roomId;
  }

  private startMatch(
    roomId: string,
    players: Map<string, string>,
    botDifficulty?: BotDifficulty,
  ): void {
    const matchId = randomUUID();
    try {
      const [first, second] = players.keys();
      if (!first || !second) {
        throw new Error(`Room ${roomId} does not have ${MAX_PLAYERS_PER_ROOM} seated players`);
      }
      const roster: Roster = [first, second];
      const { engine, updates } = GameEngine.start(roster, undefined, this.dealerFactory());
      const payload = this.parseUpdates(matchId, updates);

      const active: ActiveMatch = { matchId, engine };
      if (botDifficulty) {
        active.bot = this.botFactory(botDifficulty, {
          onShoot: (target) => this.botShoot(roomId, active, target),
          onError: (error) => this.handleBotError(roomId, active, error),
        });
      }

      this.matches.set(roomId, active);
      this.logger.log(
        engine.seed === null
          ? `Match ${matchId} started in room ${roomId}`
          : `Match ${matchId} started in room ${roomId} (seed ${engine.seed})`,
      );
      this.broadcastUpdates(roomId, active, payload);
    } catch (error) {
      this.logger.error(`Failed to start match ${matchId} in room ${roomId}`, error);
      try {
        const errorPayload: LobbyErrorPayload = { message: "Failed to start match" };
        this.server.to(channel(roomId)).emit("lobby:error", errorPayload);
      } catch (emitError) {
        this.logger.error(`Room ${roomId}: failed to emit start failure`, emitError);
      } finally {
        this.closeRoom(roomId);
      }
    }
  }

  // Terminates a running match after an unexpected server error, notifies any connected sockets
  // in the room with a validated terminal update, and always closes the room.
  private abortActiveMatch(roomId: string, active: ActiveMatch): void {
    try {
      let updates: GameUpdatesPayload["updates"] = [
        { type: "match_end", result: { kind: "terminated", reason: "server_error" } },
      ];
      try {
        if (active.engine.snapshot().status === "running") {
          updates = active.engine.terminate("server_error");
        }
      } catch (terminateError) {
        this.logger.error(
          `Match ${active.matchId} in room ${roomId}: engine terminate failed`,
          terminateError,
        );
      }
      const payload = this.parseUpdates(active.matchId, updates);
      this.server.to(channel(roomId)).emit("game:updates", payload);
    } catch (emitError) {
      this.logger.error(
        `Match ${active.matchId} in room ${roomId}: failed to emit termination`,
        emitError,
      );
    } finally {
      this.closeRoom(roomId);
    }
  }

  // A player left mid-match: the other player wins by forfeit.
  private forfeitMatch(roomId: string, leaverId: string): void {
    const active = this.matches.get(roomId);
    if (!active) {
      return;
    }

    let payload: GameUpdatesPayload | undefined;
    try {
      if (active.engine.snapshot().status === "running") {
        payload = this.parseUpdates(active.matchId, active.engine.forfeit(leaverId));
      }
    } catch (error) {
      this.logger.error(
        `Match ${active.matchId} in room ${roomId}: forfeit of ${leaverId} failed`,
        error,
      );
      this.abortActiveMatch(roomId, active);
      return;
    }

    if (payload) {
      this.logger.log(`Match ${active.matchId} in room ${roomId}: ${leaverId} forfeited`);
      this.broadcastUpdates(roomId, active, payload);
    } else {
      this.closeRoom(roomId);
    }
  }

  // A finished match closes its room: everyone left in it is unseated and may create or join another.
  private closeRoom(roomId: string): void {
    this.matches.get(roomId)?.bot?.dispose();
    // No grace period of this room may forfeit anything later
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
    this.logger.log(`Room ${roomId} closed`);
  }

  private broadcastPlayers(roomId: string): void {
    const payload: LobbyRoomUpdatedPayload = {
      roomId,
      players: Array.from(this.rooms.get(roomId)?.keys() ?? []),
    };
    this.server.to(channel(roomId)).emit("lobby:room_updated", payload);
  }

  private emitGameError(to: Pick<Socket, "emit">, code: GameErrorCode, message: string): void {
    const payload: GameErrorPayload = { code, message };
    to.emit("game:error", gameErrorSchema.parse(payload));
  }

  private emitError(client: Socket, message: string): void {
    const payload: LobbyErrorPayload = { message };
    client.emit("lobby:error", payload);
  }
}
