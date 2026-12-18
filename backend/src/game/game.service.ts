import { Inject, Injectable, Logger, type OnModuleDestroy } from "@nestjs/common";
import {
  gameErrorSchema,
  makeBotId,
  type BotDifficulty,
  type GameErrorCode,
  type GameErrorPayload,
  type GameShootPayload,
  type GameUpdatesPayload,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
  type MatchResult,
  type ShotTarget,
  type UserId,
} from "@pointblank/shared";
import { randomBytes, randomUUID } from "node:crypto";
import { Server, Socket } from "socket.io";
import type { Roster } from "./engine";
import { GameEventBus, type MatchInfo, type MatchUpdatesEvent } from "./events";
import {
  BOT_FACTORY,
  DEALER_FACTORY,
  type BotFactory,
  type DealerFactory,
} from "./game.tokens";
import { Match, nowMs, type ShotRefusal, type ShotResult } from "./match";
import { MATCH_CLOCK, type MatchClockConfig } from "./match-clock";
import { getPlayerId } from "./player-id";

const MAX_PLAYERS_PER_ROOM = 2;
// The seat of an AI player: no socket holds it
const BOT_SOCKET_ID = "bot";

const SHOT_REFUSAL_MAP: Readonly<Record<ShotRefusal, { code: GameErrorCode; message: string }>> = {
  not_your_turn: { code: "NOT_YOUR_TURN", message: "Not your turn" },
  not_in_match: { code: "ACTOR_NOT_IN_MATCH", message: "You are not in this match" },
  // A shot after room cleanup gets ACTOR_NOT_IN_MATCH.
  // Keep match_over here to cover every engine refusal.
  match_over: { code: "MATCH_ENDED", message: "The match is over" },
  match_paused: {
    code: "MATCH_PAUSED",
    message: "The match is paused until the other player reconnects",
  },
  turn_over: { code: "TURN_OVER", message: "That turn is over" },
};

// What the service keeps about a running match for its events (GameEvents).
// Present in `matchMeta` once `matchStarted` has gone out: a match that fails to start is never
// entered and sends no event at all.
type MatchMeta = {
  readonly info: MatchInfo;
  // On the monotonic clock, for the match's duration
  readonly startedAtMs: number;
  // The result of the match_end last published. matchEnded repeats it, so it never contradicts
  // the batches; a match that closes without one ends as terminated by the server.
  endResult?: MatchResult;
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
  // roomId -> the running match; closeRoom disposes it and drops it.
  private matches = new Map<string, Match>();
  // What the events of each match need. Keyed by the match itself, so it can't drift from
  // `matches`: a match that is no longer in `matches` publishes nothing (see publishUpdates).
  private matchMeta = new WeakMap<Match, MatchMeta>();
  // userId -> the room of the match waiting for that user, while their seat's socket is gone.
  // A user holds at most one seat, so this is how a new socket finds its match. The match
  // itself holds the away timer.
  private awaitingReconnect = new Map<string, string>();
  // userId -> the latest socket of that user that connected while the user held a seat. If the
  // seat's socket drops mid-match, this one takes over: the client may have reconnected
  // before the server noticed the old connection was dead. An entry lives only while its
  // user holds the seat and that socket is connected; losing either removes it.
  private standIns = new Map<string, string>();
  // Set once the app shuts down; see onModuleDestroy
  private destroyed = false;

  constructor(
    @Inject(DEALER_FACTORY) private readonly dealerFactory: DealerFactory,
    @Inject(BOT_FACTORY) private readonly botFactory: BotFactory,
    @Inject(MATCH_CLOCK) private readonly clockConfig: MatchClockConfig,
    private readonly events: GameEventBus,
  ) {}

  // Nest calls this before it closes the sockets, so their events still arrive afterwards:
  // `destroyed` makes the handlers ignore disconnects and refuse new rooms, or each could start
  // a timer that outlives the app. Running matches don't end here, so they send no matchEnded.
  onModuleDestroy(): void {
    this.destroyed = true;
    for (const match of this.matches.values()) {
      match.dispose();
    }
    this.awaitingReconnect.clear();
    this.matches.clear();
    this.rooms.clear();
    this.standIns.clear();
  }

  setServer(server: Server): void {
    this.server = server;
  }

  createRoom(client: Socket, roomId: string): void {
    // onModuleDestroy emptied `rooms`, so refusing new ones means no match, and no timer, can
    // start while the app shuts down
    if (this.destroyed) {
      this.emitError(client, "The server is shutting down");
      return;
    }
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

    // A forfeit already due takes precedence over this leave.
    const match = this.matches.get(roomId);
    if (match?.resolveDeadline(nowMs()) && !this.matches.has(roomId)) {
      return;
    }

    // Leave the channel first: the socket is still connected, unlike on a disconnect,
    // and must not hear the room_updated or match_end that vacating the seat sends
    client.leave(channel(roomId));
    this.vacateSeat(roomId, getPlayerId(client));

    const payload: LobbyRoomPayload = { roomId };
    client.emit("lobby:room_left", payload);
  }

  // A match against the AI (#23), in a room of its own that starts at once
  playBot(client: Socket, difficulty: BotDifficulty): void {
    // As in createRoom: no match may start while the app shuts down
    if (this.destroyed) {
      this.emitError(client, "The server is shutting down");
      return;
    }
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
  shoot(client: Socket, { matchId, target, turn }: GameShootPayload): void {
    const roomId = this.seatOf(client);
    const match = roomId ? this.matches.get(roomId) : undefined;
    if (!roomId || !match || match.id !== matchId) {
      this.emitGameError(client, "ACTOR_NOT_IN_MATCH", "You are not in this match");
      return;
    }
    const playerId = getPlayerId(client);
    const refused = this.runOrAbort(match, "shot failed", () =>
      this.broadcastShot(match, match.playerShot(playerId, target, turn, nowMs())),
    );
    if (refused && this.matches.get(roomId) === match) {
      const refusal = SHOT_REFUSAL_MAP[refused];
      this.emitGameError(client, refusal.code, refusal.message);
    }
  }

  // Keep the shot and its broadcast in the same runOrAbort. If the room misses the new turn,
  // its clock must not keep running against players who never saw it.
  private broadcastShot(match: Match, result: ShotResult): ShotRefusal | null {
    if (!result.ok) {
      return result.error;
    }
    this.broadcast(match, result.payload);
    return null;
  }

  // The player on turn ran out of time: the server shoots them at themselves, or, on their
  // second timeout in a row, they forfeit
  private onTurnRanOut(match: Match, playerId: string, forfeits: boolean, now: number): void {
    const { roomId } = match;
    // No Nest handler around a timer, so nothing may be thrown out of it
    this.runOrAbort(match, "turn timeout failed", () => {
      if (forfeits) {
        this.logger.log(`Match ${match.id} in room ${roomId}: ${playerId} timed out twice in a row`);
        this.forfeitMatch(roomId, playerId);
        return;
      }
      this.logger.log(`Match ${match.id} in room ${roomId}: ${playerId} ran out of time`);
      const refused = this.broadcastShot(match, match.timeoutShot(playerId, now));
      if (refused) {
        throw new Error(`the engine refused the timed-out shot: ${refused}`);
      }
    });
  }

  // An away player's budget ran out: they lose the seat, and with it the match
  private onAwayRanOut(match: Match, playerId: string): void {
    this.logger.log(`Match ${match.id} in room ${match.roomId}: ${playerId} ran out of away time`);
    this.awaitingReconnect.delete(playerId);
    // No Nest handler around a timer, so nothing may be thrown out of it
    try {
      this.vacateSeat(match.roomId, playerId);
    } catch (error) {
      this.logger.error(`Room ${match.roomId}: forfeit of ${playerId} failed`, error);
    }
  }

  // The bot can lose a race with its own deadline. The timeout already played its turn.
  private onBotShot(match: Match, target: ShotTarget): void {
    // No Nest handler around the bot's timer, so nothing may be thrown out of it
    this.runOrAbort(match, "bot shot failed", () => {
      const refused = this.broadcastShot(match, match.botShot(target, nowMs()));
      if (refused === "turn_over") {
        return;
      }
      if (refused === "match_paused") {
        this.logger.warn(`Match ${match.id} in room ${match.roomId}: the bot shot while paused`);
      } else if (refused) {
        throw new Error(`the engine refused the bot's shot: ${refused}`);
      }
    });
  }

  private onBotFailed(match: Match, error: unknown): void {
    this.logger.error(`Match ${match.id} in room ${match.roomId}: bot failed`, error);
    this.abortActiveMatch(match);
  }

  // A new socket of a user whose seat is waiting takes it back. A socket connecting while its
  // user still holds a seat becomes that seat's stand-in. A tab open before either doesn't count.
  handleConnection(client: Socket): void {
    if (this.destroyed) {
      return;
    }
    const playerId = getPlayerId(client);
    const roomId = this.awaitingReconnect.get(playerId);
    const match = roomId && this.matches.get(roomId);
    if (roomId && match) {
      this.runOrAbort(match, `reconnect handling for ${playerId} failed`, () => {
        const now = nowMs();
        if (!match.endAway(playerId, now)) {
          return;
        }
        this.awaitingReconnect.delete(playerId);
        const turnLeft = match.turnRemainingAt(now);
        this.logger.log(
          turnLeft === null
            ? `Match ${match.id}: ${playerId} is back, the clock stays frozen`
            : `Match ${match.id}: ${playerId} is back, the clock resumes with ${turnLeft} ms`,
        );
        this.resumeSeat(client, match, now);
      });
    } else if (this.hasSeat(playerId)) {
      this.standIns.set(playerId, client.id);
    }
  }

  // A lost connection mid-match keeps the seat while the player's away budget lasts (#25, #78);
  // anywhere else the seat is freed at once
  handleDisconnect(client: Socket): void {
    if (this.destroyed) {
      return;
    }
    const playerId = getPlayerId(client);
    if (this.standIns.get(playerId) === client.id) {
      this.standIns.delete(playerId);
    }
    const roomId = this.seatOf(client);
    if (!roomId) {
      return;
    }
    const match = this.matches.get(roomId);
    if (!match) {
      this.vacateSeat(roomId, playerId);
      return;
    }
    const standIn = this.server.sockets.sockets.get(this.standIns.get(playerId) ?? "");
    if (standIn?.connected) {
      this.runOrAbort(match, `stand-in resume for ${playerId} failed`, () => {
        const now = nowMs();
        match.resolveDeadline(now);
        if (this.matches.get(roomId) === match) {
          this.resumeSeat(standIn, match, now);
        }
      });
    } else {
      this.runOrAbort(match, `pausing for ${playerId} failed`, () =>
        this.pauseForAway(match, playerId),
      );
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

  // Seats `client` for its user in the running match: it gets a snapshot of the match and who
  // else is away, the room hears that the match goes on, and so does the bot
  private resumeSeat(client: Socket, match: Match, now: number): void {
    const { roomId } = match;
    const playerId = getPlayerId(client);
    this.rooms.get(roomId)?.set(playerId, client.id);
    this.standIns.delete(playerId);
    client.join(channel(roomId));
    client.emit("game:snapshot", match.snapshot(now));
    // A socket that is new to the room missed who else is away, and how long they have left now
    for (const announcement of match.awayAnnouncements(now)) {
      client.emit("game:player_disconnected", announcement);
    }
    this.server
      .to(channel(roomId))
      .emit("game:player_reconnected", match.reconnectedAnnouncement(playerId, now));
    this.logger.log(`Room ${roomId}: ${playerId} is back on socket ${client.id}`);
    // Last: a bot that fails to resume ends the match, and `client` is in the room by now to hear it
    match.resumeBot();
  }

  // Freezes the turn clock and gives the player what is left of their away budget: every drop
  // draws from the same budget, so dropping and returning never buys time
  private pauseForAway(match: Match, playerId: string): void {
    const { roomId } = match;
    const now = nowMs();
    const remaining = match.startAway(playerId, now);
    if (remaining === null) {
      return; // an overdue timeout already ended the match
    }
    if (remaining <= 0) {
      // Nothing left to wait for, so the match didn't pause: the player is out
      this.logger.log(`Match ${match.id}: ${playerId} dropped with no away time left`);
      this.vacateSeat(roomId, playerId);
      return;
    }
    this.awaitingReconnect.set(playerId, roomId);
    this.server
      .to(channel(roomId))
      .emit("game:player_disconnected", match.awayAnnouncement(playerId, now));
    this.logger.log(
      `Match ${match.id}: ${playerId} is away, clock frozen, ${remaining} ms of away time left`,
    );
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
    const opened = this.openMatch(roomId, players, botDifficulty);
    if (!opened) {
      return;
    }
    // The match has started: whatever fails from here on ends it with server_error, and its
    // events say so. Its first batch goes out with matchStarted, so a listener that publishes
    // on matchStarted can't get its event in between.
    const { match, meta, payload } = opened;
    this.matchMeta.set(match, meta);
    this.events.publishAll([
      ["matchStarted", { match: meta.info, seed: match.seed }],
      ["matchUpdates", this.updatesEvent(meta.info, payload, meta.info.startedAt)],
    ]);
    if (this.matches.get(roomId) === match) {
      this.runOrAbort(match, "opening bot notification failed", () => match.showBot(payload.updates));
    }
  }

  // Sets the match up and sends the room its opening batch. If any of that fails, the room hears
  // lobby:error and closes, the match never started, and it returns null.
  private openMatch(
    roomId: string,
    players: Map<string, string>,
    botDifficulty?: BotDifficulty,
  ): { match: Match; meta: MatchMeta; payload: GameUpdatesPayload } | null {
    const matchId = randomUUID();
    try {
      const [first, second] = players.keys();
      if (!first || !second) {
        throw new Error(`Room ${roomId} does not have ${MAX_PLAYERS_PER_ROOM} seated players`);
      }
      const roster: Roster = [first, second];
      const bot =
        botDifficulty === undefined
          ? undefined
          : this.botFactory(botDifficulty, {
              onShoot: (target) => this.onBotShot(match, target),
              onError: (error) => this.onBotFailed(match, error),
            });
      const match: Match = new Match(
        { id: matchId, roomId, roster, dealer: this.dealerFactory(), clock: this.clockConfig, bot },
        {
          turnRanOut: (playerId, forfeits, now) => this.onTurnRanOut(match, playerId, forfeits, now),
          awayRanOut: (playerId) => this.onAwayRanOut(match, playerId),
        },
      );
      const startedAtMs = nowMs();
      const meta: MatchMeta = {
        // Frozen copies: listeners must not reach the roster the match itself holds
        info: Object.freeze({ matchId, roomId, players: Object.freeze<Roster>([...roster]), startedAt: new Date() }),
        startedAtMs,
      };
      // In `matches` before the first timer is armed, so closeRoom disposes it whatever fails next
      this.matches.set(roomId, match);
      const payload = match.open(startedAtMs);
      this.logger.log(
        match.seed === null
          ? `Match ${matchId} started in room ${roomId}`
          : `Match ${matchId} started in room ${roomId} (seed ${match.seed})`,
      );
      // Not broadcast(): the bot sees this batch only once the match is announced
      this.server.to(channel(roomId)).emit("game:updates", payload);
      return { match, meta, payload };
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
      return null;
    }
  }

  // Sends a batch of the match to its room. A batch that ends the match closes the room, even
  // if sending it failed; any other batch is then shown to the bot, after the room, so a bot
  // that fails can't end the match halfway through this batch.
  private broadcast(match: Match, payload: GameUpdatesPayload): void {
    const ended = payload.updates.at(-1)?.type === "match_end";
    try {
      this.server.to(channel(match.roomId)).emit("game:updates", payload);
    } finally {
      // After the room, so listeners don't delay the players. Published even if sending failed:
      // the engine committed the batch, and matchEnded must find it already out
      this.publishUpdates(match, payload);
      if (ended) {
        this.closeRoom(match.roomId);
      }
    }
    if (!ended) {
      match.showBot(payload.updates);
    }
  }

  // Runs one step of a match's handling. If it throws, logs `failure` and ends the match with
  // server_error, so a failed step neither leaves the room stuck nor escapes a timer callback.
  // Returns the step's result, or undefined once the match is aborted.
  private runOrAbort<T>(match: Match, failure: string, step: () => T): T | undefined {
    try {
      return step();
    } catch (error) {
      this.logger.error(`Match ${match.id} in room ${match.roomId}: ${failure}`, error);
      this.abortActiveMatch(match);
      return undefined;
    }
  }

  // Terminates a running match after an unexpected server error, notifies any connected sockets
  // in the room with a validated terminal update, and always closes the room. A match whose room
  // already closed is over, and its end already went out: terminating it would report a match a
  // player won as a server error. That happens when sending a batch that ends the match fails.
  private abortActiveMatch(match: Match): void {
    const { roomId } = match;
    if (this.matches.get(roomId) !== match) {
      return;
    }
    try {
      const { payload, engineError } = match.terminate();
      if (engineError !== undefined) {
        this.logger.error(`Match ${match.id} in room ${roomId}: engine terminate failed`, engineError);
      }
      try {
        this.server.to(channel(roomId)).emit("game:updates", payload);
      } finally {
        this.publishUpdates(match, payload);
      }
    } catch (emitError) {
      this.logger.error(`Match ${match.id} in room ${roomId}: failed to emit termination`, emitError);
    } finally {
      this.closeRoom(roomId);
    }
  }

  // A player left mid-match: the other player wins by forfeit.
  private forfeitMatch(roomId: string, leaverId: string): void {
    const match = this.matches.get(roomId);
    if (!match) {
      return;
    }

    this.runOrAbort(match, `forfeit of ${leaverId} failed`, () => {
      const payload = match.forfeit(leaverId);
      if (payload === null) {
        this.closeRoom(roomId);
        return;
      }
      this.logger.log(`Match ${match.id} in room ${roomId}: ${leaverId} forfeited`);
      this.broadcast(match, payload);
    });
  }

  // A finished match closes its room: everyone left in it is unseated and may create or join another.
  // The bookkeeping goes first, so nothing that throws below can leave a seat or a stand-in behind.
  private closeRoom(roomId: string): void {
    const match = this.matches.get(roomId);
    const meta = match && this.matchMeta.get(match);
    const seats = this.rooms.get(roomId);
    for (const [playerId, awaitingRoomId] of this.awaitingReconnect) {
      if (awaitingRoomId === roomId) {
        this.awaitingReconnect.delete(playerId);
      }
    }
    // Whoever is still seated loses the seat here, and with it any stand-in
    for (const playerId of seats?.keys() ?? []) {
      this.standIns.delete(playerId);
    }
    this.rooms.delete(roomId);
    this.matches.delete(roomId);
    // No timer of this match may fire later, the bot's included
    try {
      match?.dispose();
    } catch (error) {
      this.logger.error(`Room ${roomId}: disposing match ${match?.id} failed`, error);
    }
    try {
      this.server.in(channel(roomId)).socketsLeave(channel(roomId));
    } catch (error) {
      this.logger.error(`Room ${roomId}: emptying the room failed`, error);
    }
    this.logger.log(`Room ${roomId} closed`);
    if (match && meta) {
      this.events.publish("matchEnded", {
        match: meta.info,
        result: meta.endResult ?? { kind: "terminated", reason: "server_error" },
        endedAt: new Date(),
        durationMs: Math.max(0, nowMs() - meta.startedAtMs),
      });
    }
  }

  // Publishes a batch of the match as matchUpdates, once its matchStarted went out and while it
  // is still its room's match
  private publishUpdates(match: Match, payload: GameUpdatesPayload): void {
    const meta = this.matchMeta.get(match);
    if (!meta || this.matches.get(match.roomId) !== match) {
      return;
    }
    const last = payload.updates.at(-1);
    if (last?.type === "match_end") {
      meta.endResult = last.result;
    }
    this.events.publish("matchUpdates", this.updatesEvent(meta.info, payload, new Date()));
  }

  private updatesEvent(info: MatchInfo, payload: GameUpdatesPayload, at: Date): MatchUpdatesEvent {
    return {
      match: info,
      // Already deeply frozen by gameUpdatesSchema
      updates: payload.updates,
      turn: payload.turn,
      timedOut: payload.timedOut,
      at,
    };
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
