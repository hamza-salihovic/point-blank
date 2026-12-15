import { Logger, type INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import {
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  runningMatchSnapshotSchema,
  type GameErrorCode,
  type GamePlayerDisconnectedPayload,
  type GamePlayerReconnectedPayload,
  type GameSnapshotPayload,
  type GameUpdatesPayload,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
  type RunningMatchSnapshot,
  type Shell,
  type ShotTarget,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lastTurn, shoot, shotRefused } from "../../test/game-shots";
import { expectLifecycle, GameEventLog, publishedBatches, receivedBatches } from "../../test/game-events";
import { scriptedDealer } from "../../test/scripted-dealer";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { GameEngine, MAX_SEED, RandomDealer, type Dealer } from "./engine";
import { GAME_EVENTS, type GameEvents, type MatchUpdatesEvent } from "./events";
import { GameGateway } from "./game.gateway";
import { GameModule } from "./game.module";
import { GameService } from "./game.service";
import { DEALER_FACTORY, type DealerFactory } from "./game.tokens";
import { Match } from "./match";
import { MATCH_CLOCK, MatchClock, type MatchClockConfig } from "./match-clock";

// Real Socket.IO server and clients: a fresh GameModule app per test, so rooms never leak between tests
let app: INestApplication;
let url: string;
const players: TestPlayer[] = [];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns a fresh scripted dealer for each match started on this app
function scripted(loadouts: Shell[][], starter: 0 | 1 = 0): DealerFactory {
  return () => scriptedDealer(loadouts, starter);
}

// A short away budget, so tests stay fast, and a turn clock long enough that it never fires
// unless a test shortens it
const TEST_CLOCK: MatchClockConfig = { turnMs: 10_000, roundHeadStartMs: 2_000, awayBudgetMs: 150, minAwayChargeMs: 0 };
const TEST_AWAY_BUDGET_MS = TEST_CLOCK.awayBudgetMs;
// A turn clock short enough that the tests can let it run out
const FAST_CLOCK: MatchClockConfig = { turnMs: 150, roundHeadStartMs: 0, awayBudgetMs: 150, minAwayChargeMs: 0 };

type StartAppOptions = {
  dealerFactory?: DealerFactory;
  clock?: MatchClockConfig;
};

async function startApp(options: StartAppOptions = {}): Promise<void> {
  let builder = Test.createTestingModule({ imports: [GameModule] })
    .overrideProvider(MATCH_CLOCK)
    .useValue(options.clock ?? TEST_CLOCK);
  if (options.dealerFactory) {
    builder = builder.overrideProvider(DEALER_FACTORY).useValue(options.dealerFactory);
  }
  app = (await builder.compile()).createNestApplication({ logger: false });
  url = await listen(app);
}

// Signs like the app does (JWT_SECRET comes from vitest.config.mts)
const jwt = new JwtService({ secret: process.env.JWT_SECRET });

// Connects as a logged-in user: a fresh user id per player unless one is given
async function connect(userId: string = randomUUID()): Promise<TestPlayer> {
  const token = await jwt.signAsync({ sub: userId });
  const player = await TestPlayer.connect(url, `${AUTH_COOKIE}=${token}`);
  players.push(player);
  return player;
}

// Resolves with the creator's player id (their user id)
async function createRoom(player: TestPlayer, roomId: string) {
  const created = player.next<LobbyRoomPayload>("lobby:room_created");
  const updated = player.next<LobbyRoomUpdatedPayload>("lobby:room_updated");
  player.emit("lobby:create_room", { roomId });
  const [createdPayload, updatedPayload] = await Promise.all([created, updated]);
  return { created: createdPayload, updated: updatedPayload, playerId: updatedPayload.players[0] };
}

function joinRoom(player: TestPlayer, roomId: string) {
  return player.send<LobbyRoomUpdatedPayload>("lobby:join_room", { roomId }, "lobby:room_updated");
}

function refused(player: TestPlayer, event: string, roomId: string) {
  return player.send<LobbyErrorPayload>(event, { roomId }, "lobby:error");
}

async function restartApp(options: StartAppOptions = {}): Promise<void> {
  await app.close();
  await startApp(options);
}

// A game:error with this code; clients branch on the code, so its message may be reworded
function gameError(code: GameErrorCode) {
  return { code, message: expect.any(String) };
}

const sixLive: Shell[] = Array<Shell>(6).fill("live");

// Shoots and waits until the other player has the updates too, so neither player's next
// `next("game:updates")` can pick up this shot's broadcast late
async function play(
  shooter: TestPlayer,
  other: TestPlayer,
  matchId: string,
  target: ShotTarget,
): Promise<GameUpdatesPayload> {
  const [payload] = await Promise.all([
    shoot(shooter, matchId, target),
    other.next<GameUpdatesPayload>("game:updates"),
  ]);
  return payload;
}

// Five live shots at the opponent, alternating from `first`, who wins the round.
// Resolves with the round-ending updates batch.
async function winRound(first: TestPlayer, second: TestPlayer, matchId: string) {
  for (const [shooter, other] of [
    [first, second],
    [second, first],
    [first, second],
    [second, first],
  ]) {
    await play(shooter, other, matchId, "opponent");
  }
  return play(first, second, matchId, "opponent");
}

// The match's room is closed: its id is free again, and both players may sit down again
async function expectRoomClosed(a: TestPlayer, b: TestPlayer, roomId = "room-1") {
  await expect(refused(await connect(), "lobby:join_room", roomId)).resolves.toEqual({
    message: "Room does not exist",
  });
  await createRoom(a, roomId);
  await expect(joinRoom(b, roomId)).resolves.toMatchObject({ roomId });
}

// Two players in roomId, with the match started; resolves once both have the opening updates
async function startMatch(roomId = "room-1") {
  const a = await connect();
  const b = await connect();
  const { playerId: aId } = await createRoom(a, roomId);
  const aUpdates = a.next<GameUpdatesPayload>("game:updates");
  const bUpdates = b.next<GameUpdatesPayload>("game:updates");
  const joined = await joinRoom(b, roomId);
  const [updatesForA, updatesForB] = await Promise.all([aUpdates, bUpdates]);
  const turnStart = updatesForA.updates.find((u) => u.type === "turn_start");
  return {
    a,
    b,
    aId,
    bId: joined.players[1],
    matchId: updatesForA.matchId,
    firstTurnId: turnStart?.playerId,
    updatesForA,
    updatesForB,
  };
}

function endsMatch(payload: GameUpdatesPayload): boolean {
  return payload.updates.at(-1)?.type === "match_end";
}

// Record every attempted batch and fail the first matching send, as a failing adapter would.
// Spy on the instance because Nest's adapter brings its own copy of the Server class.
function failFirstBroadcastWhere(matches: (payload: GameUpdatesPayload) => boolean): GameUpdatesPayload[] {
  const { server } = app.get(GameGateway);
  const sent: GameUpdatesPayload[] = [];
  const to = server.to.bind(server);
  let failed = false;
  vi.spyOn(server, "to").mockImplementation((room) => {
    const operator = to(room);
    return new Proxy(operator, {
      get(target, key, receiver) {
        if (key !== "emit") {
          return Reflect.get(target, key, receiver);
        }
        return (event: string, ...args: unknown[]) => {
          if (event === "game:updates") {
            const payload = args[0] as GameUpdatesPayload;
            sent.push(payload);
            if (!failed && matches(payload)) {
              failed = true;
              throw new Error("broadcast boom");
            }
          }
          return target.emit(event, ...args);
        };
      },
    });
  });
  return sent;
}

// Asserts that no private engine properties (hidden shell order or seed) appear anywhere in a payload
function expectNoPrivateEngineFields(value: unknown): void {
  const seen = new Set<object>();
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object" || seen.has(node)) {
      return;
    }
    seen.add(node);
    expect(node).not.toHaveProperty("shells");
    expect(node).not.toHaveProperty("magazine");
    expect(node).not.toHaveProperty("seed");
    for (const child of Object.values(node as Record<string, unknown>)) {
      walk(child);
    }
  };
  walk(value);
}

beforeEach(async () => {
  await startApp();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const player of players.splice(0)) {
    player.disconnect();
  }
  await app.close();
});

describe("handshake", () => {
  it("refuses a connection without a session cookie", async () => {
    await expect(TestPlayer.connect(url)).rejects.toThrow("Unauthorized");
  });

  it("refuses a token signed with another secret", async () => {
    const forged = await new JwtService({ secret: "attacker" }).signAsync({
      sub: randomUUID(),
    });

    await expect(
      TestPlayer.connect(url, `${AUTH_COOKIE}=${forged}`),
    ).rejects.toThrow("Unauthorized");
  });

  it("accepts a valid session cookie sent along with other cookies", async () => {
    const token = await jwt.signAsync({ sub: randomUUID() });

    const player = await TestPlayer.connect(
      url,
      `theme=dark; ${AUTH_COOKIE}=${token}; lang=de`,
    );
    players.push(player);

    expect(player.socket.connected).toBe(true);
  });
});

describe("player identity", () => {
  it("seats a player under the user id from their session cookie", async () => {
    const userId = randomUUID();
    const a = await connect(userId);

    const { playerId } = await createRoom(a, "room-1");

    expect(playerId).toBe(userId);
  });
});

describe("lobby:create_room", () => {
  it("seats the creator and sends room_created then room_updated", async () => {
    const a = await connect();

    const { created, updated, playerId } = await createRoom(a, "room-1");

    expect(created).toEqual({ roomId: "room-1" });
    expect(updated).toEqual({ roomId: "room-1", players: [playerId] });
    expect(a.eventsSince(0)).toEqual(["lobby:room_created", "lobby:room_updated"]);
  });

  it("trims the room id", async () => {
    const a = await connect();
    const b = await connect();

    const { created } = await createRoom(a, "  room-1  ");
    expect(created).toEqual({ roomId: "room-1" });

    await expect(joinRoom(b, "room-1")).resolves.toMatchObject({ roomId: "room-1" });
  });

  it("refuses a room id that is taken, without telling anyone else", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");
    const mark = a.received.length;

    await expect(refused(b, "lobby:create_room", "room-1")).resolves.toEqual({
      message: "Room already exists",
    });

    await settle();
    expect(a.eventsSince(mark)).toEqual([]);
  });

  it("refuses a second room for a player who already has a seat, and changes nothing", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    await expect(refused(a, "lobby:create_room", "room-2")).resolves.toEqual({
      message: "You are already in a room",
    });

    // room-2 was never created
    await expect(createRoom(b, "room-2")).resolves.toBeDefined();
  });

  it("never broadcasts to a player whose socket id is used as a room id", async () => {
    // Socket.IO keeps every socket in a private room named after its id.
    // A player-chosen lobby room id must not be able to reach it.
    const victim = await connect();
    const attacker = await connect();

    const { created, updated } = await createRoom(attacker, victim.socketId);
    expect(created).toEqual({ roomId: victim.socketId });
    expect(updated.players).toHaveLength(1);

    await settle();
    expect(victim.eventsSince(0)).toEqual([]);
  });
});

describe("lobby:join_room", () => {
  it("seats the second player and sends the player list, in seat order, to both", async () => {
    const a = await connect();
    const b = await connect();
    const { playerId: aId } = await createRoom(a, "room-1");

    const aUpdate = a.next<LobbyRoomUpdatedPayload>("lobby:room_updated");
    const bUpdate = await joinRoom(b, "room-1");

    expect(bUpdate.players).toHaveLength(2);
    expect(bUpdate.players[0]).toBe(aId);
    expect(bUpdate.players[1]).toMatch(UUID);
    await expect(aUpdate).resolves.toEqual(bUpdate);
  });

  it("refuses a third player, and only the third player hears about it", async () => {
    const { a, b } = await startMatch();
    const c = await connect();
    await settle();
    const marks = [a.received.length, b.received.length];

    await expect(refused(c, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "Room is full",
    });

    await settle();
    expect(a.eventsSince(marks[0])).toEqual([]);
    expect(b.eventsSince(marks[1])).toEqual([]);
  });

  it("refuses a room that does not exist", async () => {
    const a = await connect();

    await expect(refused(a, "lobby:join_room", "nope")).resolves.toEqual({
      message: "Room does not exist",
    });
  });

  it("refuses a player who already sits in their own room", async () => {
    const a = await connect();
    await createRoom(a, "room-1");

    await expect(refused(a, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "You are already in a room",
    });
  });

  it("refuses a player who already sits in another room, and leaves both rooms alone", async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    await createRoom(a, "room-1");
    const { playerId: bId } = await createRoom(b, "room-2");

    await expect(refused(a, "lobby:join_room", "room-2")).resolves.toEqual({
      message: "You are already in a room",
    });

    // room-2 still has a free seat, so a was not added to it
    const update = await joinRoom(c, "room-2");
    expect(update.players).toHaveLength(2);
    expect(update.players[0]).toBe(bId);
  });
});

describe("payload validation", () => {
  it.each([
    ["no payload", undefined],
    ["no roomId", {}],
    ["empty roomId", { roomId: "" }],
    ["whitespace-only roomId", { roomId: "   " }],
    ["roomId over 20 chars", { roomId: "r".repeat(21) }],
    ["non-string roomId", { roomId: 42 }],
  ])("answers %s with an exception and changes nothing", async (_case, payload) => {
    for (const event of ["lobby:create_room", "lobby:join_room", "lobby:leave_room"]) {
      const player = await connect();

      const error = await player.send<{ message: string; issues: unknown[] }>(
        event,
        payload,
        "exception",
      );

      expect(error.message).toBe("Validation failed");
      expect(error.issues.length).toBeGreaterThan(0);
      await settle(20);
      expect(player.eventsSince(0)).toEqual(["exception"]);
    }

    // Nobody was seated by the rejected payloads
    const fresh = await connect();
    await expect(createRoom(fresh, "room-1")).resolves.toBeDefined();
  });

  it("accepts a room id of exactly 20 chars", async () => {
    const a = await connect();

    const { created } = await createRoom(a, "r".repeat(20));
    expect(created.roomId).toHaveLength(20);
  });
});

describe("match start", () => {
  it("starts when the second player joins: room_updated, then game:updates to both", async () => {
    const { a, b, updatesForA, updatesForB } = await startMatch();

    expect(updatesForA).toEqual(updatesForB);
    expect(a.eventsSince(0)).toEqual([
      "lobby:room_created",
      "lobby:room_updated",
      "lobby:room_updated",
      "game:updates",
    ]);
    expect(b.eventsSince(0)).toEqual(["lobby:room_updated", "game:updates"]);
  });

  it("sends the opening match updates without exposing hidden shell order or seed", async () => {
    const { aId, bId, updatesForA } = await startMatch();

    expect(gameUpdatesSchema.safeParse(updatesForA).success).toBe(true);
    expect(Object.keys(updatesForA).sort()).toEqual(["matchId", "timedOut", "turn", "turnRemainingMs", "updates"]);
    expect(updatesForA.matchId).toMatch(UUID);
    expect(updatesForA.updates).toHaveLength(4);
    expect(updatesForA.updates.map((u) => u.type)).toEqual([
      "match_start",
      "round_start",
      "loadout_announcement",
      "turn_start",
    ]);

    const [matchStart, roundStart, loadout, turnStart] = updatesForA.updates;
    expect(Object.keys(matchStart).sort()).toEqual(["maxRounds", "players", "type"]);
    expect(matchStart).toEqual({
      type: "match_start",
      players: [aId, bId],
      maxRounds: 3,
    });

    expect(Object.keys(roundStart).sort()).toEqual(["hp", "round", "type"]);
    expect(roundStart).toEqual({
      type: "round_start",
      round: 1,
      hp: { [aId]: 3, [bId]: 3 },
    });

    expect(Object.keys(loadout).sort()).toEqual(["shellCounts", "type"]);
    if (loadout.type !== "loadout_announcement") {
      throw new Error("Expected loadout_announcement");
    }
    expect(Object.keys(loadout.shellCounts).sort()).toEqual(["blank", "live"]);
    expect(loadout.shellCounts.live).toBeGreaterThanOrEqual(1);
    expect(loadout.shellCounts.blank).toBeGreaterThanOrEqual(1);
    const totalShells = loadout.shellCounts.live + loadout.shellCounts.blank;
    expect(totalShells).toBeGreaterThanOrEqual(2);
    expect(totalShells).toBeLessThanOrEqual(8);

    expect(Object.keys(turnStart).sort()).toEqual(["playerId", "type"]);
    if (turnStart.type !== "turn_start") {
      throw new Error("Expected turn_start");
    }
    // Unscripted RandomDealer may pick either seated player to open round 1
    expect([aId, bId]).toContain(turnStart.playerId);

    expectNoPrivateEngineFields(updatesForA);
  });

  it("creates a fresh seeded dealer per match without leaking the seed to clients", async () => {
    const created: RandomDealer[] = [];
    await restartApp({
      dealerFactory: () => {
        const dealer = new RandomDealer();
        created.push(dealer);
        return dealer;
      },
    });

    const first = await startMatch("seed-room-1");
    const second = await startMatch("seed-room-2");

    expect(created).toHaveLength(2);
    for (const dealer of created) {
      expect(Number.isInteger(dealer.seed)).toBe(true);
      expect(dealer.seed).toBeGreaterThanOrEqual(0);
      expect(dealer.seed).toBeLessThanOrEqual(MAX_SEED);
    }
    expectNoPrivateEngineFields(first.updatesForA);
    expectNoPrivateEngineFields(second.updatesForA);
  });

  it("strips whatever the engine keeps beyond the contract, like the hidden shell order", async () => {
    const realStart = GameEngine.start.bind(GameEngine);
    vi.spyOn(GameEngine, "start").mockImplementation((roster, config, dealer) => {
      const started = realStart(roster, config, dealer);
      return {
        engine: started.engine,
        updates: started.updates.map((u) =>
          u.type === "loadout_announcement"
            ? ({ ...u, magazine: ["live", "blank", "live", "blank"] } as typeof u)
            : u,
        ),
      };
    });

    const { updatesForA, updatesForB } = await startMatch();

    expect(gameUpdatesSchema.safeParse(updatesForA).success).toBe(true);
    expectNoPrivateEngineFields(updatesForA);
    expectNoPrivateEngineFields(updatesForB);
  });

  it("gives every match its own id, isolated state, and room-scoped events", async () => {
    await restartApp({ dealerFactory: scripted([["live", "blank"]], 0) });
    const first = await startMatch("room-1");
    const firstMarks = [first.a.received.length, first.b.received.length];

    const second = await startMatch("room-2");
    const secondMarks = [second.a.received.length, second.b.received.length];

    expect(second.matchId).not.toBe(first.matchId);
    await settle();
    expect(first.a.eventsSince(firstMarks[0])).toEqual([]);
    expect(first.b.eventsSince(firstMarks[1])).toEqual([]);

    // Shooting in match 1 leaves match 2 untouched with its own fresh shell order and HP
    await play(first.a, first.b, first.matchId, "opponent");
    await settle();
    expect(second.a.eventsSince(secondMarks[0])).toEqual([]);
    expect(second.b.eventsSince(secondMarks[1])).toEqual([]);

    const secondShot = await play(second.a, second.b, second.matchId, "opponent");
    expect(secondShot.updates).toEqual([
      {
        type: "shot_outcome",
        shooterId: second.aId,
        targetId: second.bId,
        shell: "live",
        targetHp: 2,
      },
      { type: "turn_start", playerId: second.bId },
    ]);
  });

  it("does not tell players outside the room", async () => {
    const outsider = await connect();
    const waiting = await connect();
    await createRoom(waiting, "room-2");
    const mark = waiting.received.length;

    await startMatch("room-1");

    await settle();
    expect(outsider.eventsSince(0)).toEqual([]);
    expect(waiting.eventsSince(mark)).toEqual([]);
  });

  it("emits lobby:error to both players and closes the room when the dealer throws during startMatch", async () => {
    let calls = 0;
    const failingFirstMatch: DealerFactory = () => {
      calls += 1;
      if (calls === 1) {
        return {
          dealLoadout: () => {
            throw new Error("secret dealer failure");
          },
          roll: () => 0,
        };
      }
      return scriptedDealer([["live", "blank"]], 0);
    };
    await restartApp({ dealerFactory: failingFirstMatch });

    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    const errorForA = a.next<LobbyErrorPayload>("lobby:error");
    const errorForB = b.next<LobbyErrorPayload>("lobby:error");
    await joinRoom(b, "room-1");

    await expect(errorForA).resolves.toEqual({ message: "Failed to start match" });
    await expect(errorForB).resolves.toEqual({ message: "Failed to start match" });
    await settle();
    expect(a.eventsSince(0)).not.toContain("game:updates");
    expect(b.eventsSince(0)).not.toContain("game:updates");

    await expectRoomClosed(a, b, "room-1");
  });
});

describe("leaving", () => {
  it("before the match: deletes the room once its last player leaves", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    a.disconnect();
    await settle();

    await expect(refused(b, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "Room does not exist",
    });
    await expect(createRoom(b, "room-1")).resolves.toBeDefined();
  });

  it("the remaining player wins by forfeit when the opponent's away budget runs out", async () => {
    const { a, b, aId, bId, matchId } = await startMatch();
    const mark = a.received.length;

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();

    const payload = await ended;
    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: aId, roundWins: { [aId]: 0, [bId]: 0 } },
        },
      ],
    });
    await settle();
    // No room_updated or extra events for a closed room
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected", "game:updates"]);
  });

  it("mid-match: the creator leaving makes the joiner the winner", async () => {
    const { a, b, aId, bId, matchId } = await startMatch();

    const ended = b.next<GameUpdatesPayload>("game:updates");
    a.disconnect();

    await expect(ended).resolves.toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: bId, roundWins: { [aId]: 0, [bId]: 0 } },
        },
      ],
    });
  });

  it("mid-match: closes the room, so the winner is unseated and the room id is free", async () => {
    const { a, b } = await startMatch();
    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();
    await ended;

    // The winner may create or join a room again
    await expect(createRoom(a, "room-2")).resolves.toBeDefined();

    // room-1 is gone and can be reused
    const c = await connect();
    await expect(refused(c, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "Room does not exist",
    });
    await expect(createRoom(c, "room-1")).resolves.toBeDefined();
  });

  it("mid-match: the winner no longer hears anything from the old room id", async () => {
    const { a, b } = await startMatch();
    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();
    await ended;
    const mark = a.received.length;

    // A new match in a room reusing the id must not reach the old winner
    await startMatch("room-1");

    await settle();
    expect(a.eventsSince(mark)).toEqual([]);
  });
});

describe("lobby:leave_room", () => {
  // A room starts its match when the second player joins, so a waiting room only ever holds its creator
  it("before the match: sends the leaver only room_left and deletes the room", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");
    const mark = a.received.length;

    const left = await a.send<LobbyRoomPayload>(
      "lobby:leave_room",
      { roomId: "room-1" },
      "lobby:room_left",
    );

    expect(left).toEqual({ roomId: "room-1" });
    await settle();
    expect(a.eventsSince(mark)).toEqual(["lobby:room_left"]);
    await expect(refused(b, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "Room does not exist",
    });
  });

  it("lets the same socket create or join another room afterwards", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");
    await createRoom(b, "room-2");

    await a.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    await expect(joinRoom(a, "room-2")).resolves.toMatchObject({ roomId: "room-2" });
  });

  it("mid-match: the player who stayed wins by forfeit, and the leaver hears only room_left", async () => {
    const { a, b, aId, bId, matchId } = await startMatch();
    await settle();
    const marks = [a.received.length, b.received.length];

    const ended = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    const payload = await ended;
    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: aId, roundWins: { [aId]: 0, [bId]: 0 } },
        },
      ],
    });
    await settle();
    expect(a.eventsSince(marks[0])).toEqual(["game:updates"]);
    expect(b.eventsSince(marks[1])).toEqual(["lobby:room_left"]);
  });

  it("acknowledges a leave even if broadcasting the forfeit fails", async () => {
    const { a, b, aId, matchId } = await startMatch();
    const sent = failFirstBroadcastWhere(endsMatch);
    const mark = b.received.length;

    b.emit("lobby:leave_room", { roomId: "room-1" });
    const reply = await b.waitFor(() => b.received[mark], "the result of leaving");

    expect(reply).toEqual({ event: "lobby:room_left", payload: { roomId: "room-1" } });
    expect(sent, "only the forfeit, even if the room never heard it").toMatchObject([
      { matchId, updates: [{ type: "match_end", result: { kind: "forfeit", winnerId: aId } }] },
    ]);
    await expectRoomClosed(a, b);
  });

  it("mid-match: closes the room, so both players may sit down again", async () => {
    const { a, b } = await startMatch();
    const ended = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    await ended;

    await createRoom(a, "room-2");
    await expect(joinRoom(b, "room-2")).resolves.toMatchObject({ roomId: "room-2" });
  });

  it("refuses a room the player has no seat in, and changes nothing", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");
    await createRoom(b, "room-2");
    const mark = a.received.length;

    await expect(refused(b, "lobby:leave_room", "room-1")).resolves.toEqual({
      message: "You are not in this room",
    });
    await expect(refused(b, "lobby:leave_room", "nope")).resolves.toEqual({
      message: "You are not in this room",
    });

    await settle();
    expect(a.eventsSince(mark)).toEqual([]);
    // Both still hold their seats
    await expect(refused(b, "lobby:create_room", "room-3")).resolves.toEqual({
      message: "You are already in a room",
    });
    const update = await joinRoom(await connect(), "room-1");
    expect(update.players).toHaveLength(2);
  });

  it("refuses a second tab of the seated user, so only the tab with the seat can leave", async () => {
    const { a, b, aId } = await startMatch();
    const idleTab = await connect(aId);
    await settle();
    const marks = [a.received.length, b.received.length];

    await expect(refused(idleTab, "lobby:leave_room", "room-1")).resolves.toEqual({
      message: "You are not in this room",
    });

    await settle();
    expect(a.eventsSince(marks[0])).toEqual([]);
    expect(b.eventsSince(marks[1])).toEqual([]);
  });

  it("refuses a second leave from the same socket", async () => {
    const a = await connect();
    await createRoom(a, "room-1");
    await a.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    await expect(refused(a, "lobby:leave_room", "room-1")).resolves.toEqual({
      message: "You are not in this room",
    });
  });
});

describe("one user in several tabs", () => {
  it("refuses a second tab a seat, so one user can't fill both seats", async () => {
    const userId = randomUUID();
    const tab1 = await connect(userId);
    const tab2 = await connect(userId);
    await createRoom(tab1, "room-1");

    await expect(refused(tab2, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "You are already in a room",
    });
    await expect(refused(tab2, "lobby:create_room", "room-2")).resolves.toEqual({
      message: "You are already in a room",
    });

    // room-1 still has its free seat
    const update = await joinRoom(await connect(), "room-1");
    expect(update.players).toHaveLength(2);
    expect(update.players[0]).toBe(userId);
  });

  it("mid-match: closing a tab without the seat changes nothing", async () => {
    const { a, b, aId } = await startMatch();
    const idleTab = await connect(aId);
    await settle();
    const marks = [a.received.length, b.received.length];

    idleTab.disconnect();

    await settle();
    expect(a.eventsSince(marks[0])).toEqual([]);
    expect(b.eventsSince(marks[1])).toEqual([]);
  });

  it("before the match: closing a tab without the seat keeps the room", async () => {
    const userId = randomUUID();
    const tab1 = await connect(userId);
    const tab2 = await connect(userId);
    await createRoom(tab1, "room-1");

    tab2.disconnect();
    await settle();

    const update = await joinRoom(await connect(), "room-1");
    expect(update.players[0]).toBe(userId);
  });

  it("mid-match: a tab opened after the seat was taken takes it over with game:snapshot when the seat's socket drops", async () => {
    const { a, b, aId, bId, matchId, firstTurnId, updatesForA } = await startMatch();
    const openingLoadout = updatesForA.updates.find((u) => u.type === "loadout_announcement");
    if (!openingLoadout || openingLoadout.type !== "loadout_announcement") {
      throw new Error("Expected opening loadout_announcement");
    }
    // Pick whichever player holds the opening turn from the unscripted RandomDealer
    const [active, other, activeId] =
      firstTurnId === aId ? [a, b, aId] : [b, a, bId];
    const lateTab = await connect(activeId);
    await settle(20);
    const markOther = other.received.length;

    const resumed = other.next<GamePlayerReconnectedPayload>("game:player_reconnected");
    active.disconnect();

    await expect(resumed).resolves.toEqual({ matchId, userId: activeId, turnRemainingMs: expect.any(Number) });
    await lateTab.waitFor(() => lateTab.received.length >= 2, "the snapshot and game:player_reconnected");

    const expectedSnapshot: RunningMatchSnapshot = {
      status: "running",
      players: [aId, bId],
      maxRounds: 3,
      startingHp: 3,
      round: 1,
      roundWins: { [aId]: 0, [bId]: 0 },
      hp: { [aId]: 3, [bId]: 3 },
      turnId: activeId,
      shellCounts: openingLoadout.shellCounts,
    };
    expect(gameSnapshotSchema.safeParse(lateTab.received[0].payload).success).toBe(true);
    expect(lateTab.received).toEqual([
      {
        event: "game:snapshot",
        payload: { matchId, roomId: "room-1", snapshot: expectedSnapshot, turn: expect.any(Number), turnRemainingMs: expect.any(Number) },
      },
      {
        event: "game:player_reconnected",
        payload: { matchId, userId: activeId, turnRemainingMs: expect.any(Number) },
      },
    ]);
    const snapshotPayload = lateTab.received[0].payload as GameSnapshotPayload;
    expect(Object.keys(snapshotPayload.snapshot).sort()).toEqual(
      Object.keys(runningMatchSnapshotSchema.shape).sort(),
    );
    expectNoPrivateEngineFields(snapshotPayload);

    // No pause: the room never heard of a disconnect, and the new tab plays on
    expect(other.eventsSince(markOther)).toEqual(["game:player_reconnected"]);
    const shotBatch = await play(lateTab, other, matchId, "opponent");
    expect(shotBatch.updates[0]).toMatchObject({
      type: "shot_outcome",
      shooterId: activeId,
    });
    await settle(TEST_AWAY_BUDGET_MS * 2);
    expect(
      other.received.some(
        (r) =>
          r.event === "game:updates" &&
          (r.payload as GameUpdatesPayload).updates.some((u) => u.type === "match_end"),
      ),
    ).toBe(false);
  });

  it("mid-match: a tab open since before the seat was taken does not take it over", async () => {
    const userId = randomUUID();
    const earlyTab = await connect(userId);
    const a = await connect(userId);
    const b = await connect();
    await createRoom(a, "room-1");
    const started = b.next<GameUpdatesPayload>("game:updates");
    await joinRoom(b, "room-1");
    await started;
    const mark = earlyTab.received.length;

    const paused = b.next<GamePlayerDisconnectedPayload>("game:player_disconnected");
    const ended = b.next<GameUpdatesPayload>("game:updates");
    a.disconnect();

    await expect(paused).resolves.toMatchObject({ userId });
    await expect(ended).resolves.toMatchObject({
      updates: [{ type: "match_end", result: { kind: "forfeit" } }],
    });
    expect(earlyTab.eventsSince(mark)).toEqual([]);
  });

  it("mid-match: a stand-in tab that is already closed does not take over", async () => {
    const { a, b, aId } = await startMatch();
    const lateTab = await connect(aId);
    lateTab.disconnect();
    await settle(20);

    const paused = b.next<GamePlayerDisconnectedPayload>("game:player_disconnected");
    a.disconnect();

    await expect(paused).resolves.toMatchObject({ userId: aId });
  });
});

describe("game:shoot", () => {
  const live: Shell = "live";
  const blank: Shell = "blank";

  // Sends the shot and expects game:error with `code` for the sender only; nobody in `others`
  // hears anything
  async function expectRefused(
    player: TestPlayer,
    payload: object,
    code: GameErrorCode,
    others: TestPlayer[],
  ) {
    await settle(20);
    const playerMark = player.received.length;
    const marks = others.map((p) => p.received.length);

    await expect(shotRefused(player, payload)).resolves.toEqual(gameError(code));

    await settle();
    expect(player.eventsSince(playerMark)).toEqual(["game:error"]);
    others.forEach((p, i) => expect(p.eventsSince(marks[i])).toEqual([]));
  }

  it("broadcasts a resolved shot to both players without exposing hidden shell order", async () => {
    await restartApp({ dealerFactory: scripted([[live, blank, blank]], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();

    const forB = b.next<GameUpdatesPayload>("game:updates");
    const forA = await shoot(a, matchId, "opponent");

    await expect(forB).resolves.toEqual(forA);
    expect(gameUpdatesSchema.safeParse(forA).success).toBe(true);
    expect(forA).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "live", targetHp: 2 },
        { type: "turn_start", playerId: bId },
      ],
    });
    expect(Object.keys(forA).sort()).toEqual(["matchId", "timedOut", "turn", "turnRemainingMs", "updates"]);
    expect(Object.keys(forA.updates[0]).sort()).toEqual([
      "shell",
      "shooterId",
      "targetHp",
      "targetId",
      "type",
    ]);
    expect(Object.keys(forA.updates[1]).sort()).toEqual(["playerId", "type"]);
    expectNoPrivateEngineFields(forA);
  });

  it("a blank at yourself keeps the turn", async () => {
    await restartApp({ dealerFactory: scripted([[blank, live]], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();

    const batch = await play(a, b, matchId, "self");

    expect(batch).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: aId, shell: "blank", targetHp: 3 },
        { type: "turn_start", playerId: aId },
      ],
    });

    // Shooter genuinely keeps the turn and fires the remaining live shell
    const followUp = await play(a, b, matchId, "opponent");
    expect(followUp.updates[0]).toEqual({
      type: "shot_outcome",
      shooterId: aId,
      targetId: bId,
      shell: "live",
      targetHp: 2,
    });
  });

  it("a blank at the opponent passes the turn", async () => {
    await restartApp({ dealerFactory: scripted([[blank, live]], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();

    const batch = await play(a, b, matchId, "opponent");

    expect(batch).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "blank", targetHp: 3 },
        { type: "turn_start", playerId: bId },
      ],
    });
  });

  it("strips whatever the engine returns beyond the contract", async () => {
    await restartApp({ dealerFactory: scripted([[live, blank]], 0) });
    const { a, b, matchId } = await startMatch();
    const realShoot = GameEngine.prototype.shoot;
    vi.spyOn(GameEngine.prototype, "shoot").mockImplementation(function (
      this: GameEngine,
      shooterId,
      target,
    ) {
      const result = realShoot.call(this, shooterId, target);
      if (!result.ok) {
        return result;
      }
      return {
        ok: true,
        updates: result.updates.map((u) =>
          u.type === "shot_outcome" ? ({ ...u, magazine: ["blank"] } as typeof u) : u,
        ),
      };
    });

    const forB = b.next<GameUpdatesPayload>("game:updates");
    const forA = await shoot(a, matchId, "opponent");
    const payloadB = await forB;

    expect(gameUpdatesSchema.safeParse(forA).success).toBe(true);
    expectNoPrivateEngineFields(forA);
    expectNoPrivateEngineFields(payloadB);
  });

  describe("refuses", () => {
    it("a shot out of turn, and the rightful shot still gets the first shell", async () => {
      await restartApp({ dealerFactory: scripted([[live, blank]], 0) });
      const { a, b, matchId } = await startMatch();

      await expectRefused(b, { matchId, target: "opponent" }, "NOT_YOUR_TURN", [a]);

      const batch = await shoot(a, matchId, "opponent");
      expect(batch.updates[0]).toMatchObject({ type: "shot_outcome", shell: "live" });
    });

    it("an unknown match", async () => {
      const { a, b } = await startMatch();

      await expectRefused(a, { matchId: randomUUID(), target: "self" }, "ACTOR_NOT_IN_MATCH", [b]);
    });

    it("a player outside the room, even with the real match id", async () => {
      const { a, b, matchId } = await startMatch();
      const outsider = await connect();

      await expectRefused(
        outsider,
        { matchId, target: "opponent", turn: 1 },
        "ACTOR_NOT_IN_MATCH",
        [a, b],
      );
    });

    it("another tab of the player whose turn it is", async () => {
      await restartApp({ dealerFactory: scripted([[live, blank]], 0) });
      const { a, b, aId, matchId } = await startMatch();
      const idleTab = await connect(aId);

      await expectRefused(
        idleTab,
        { matchId, target: "opponent", turn: 1 },
        "ACTOR_NOT_IN_MATCH",
        [a, b],
      );

      const batch = await shoot(a, matchId, "opponent");
      expect(batch.updates[0]).toMatchObject({ type: "shot_outcome", shell: "live" });
    });

    it("a player seated in another match", async () => {
      const first = await startMatch("room-1");
      const second = await startMatch("room-2");

      await expectRefused(
        second.a,
        { matchId: first.matchId, target: "opponent" },
        "ACTOR_NOT_IN_MATCH",
        [first.a, first.b, second.b],
      );
    });
  });

  it.each([
    ["no payload", undefined],
    ["no matchId", { target: "self" }],
    ["a matchId that isn't a uuid", { matchId: "room-1", target: "self" }],
    // UUID-shaped, but the variant digit is 7: z.uuid() checks it, z.guid() would not
    [
      "a matchId that isn't an RFC 9562 uuid",
      { matchId: "12345678-1234-4234-7234-123456789abc", target: "self" },
    ],
    ["an unknown target", { matchId: randomUUID(), target: "ceiling" }],
    ["no turn", { matchId: randomUUID(), target: "self", turn: undefined }],
    ["a turn of 0", { matchId: randomUUID(), target: "self", turn: 0 }],
  ])("answers %s with an exception and changes nothing", async (_case, input) => {
    const payload = input === undefined ? undefined : { turn: 1, ...input };
    const { a, b } = await startMatch();
    await settle(20);
    const marks = [a.received.length, b.received.length];

    const error = await a.send<{ message: string }>("game:shoot", payload, "exception");

    expect(error.message).toBe("Validation failed");
    await settle(20);
    expect(a.eventsSince(marks[0])).toEqual(["exception"]);
    expect(b.eventsSince(marks[1])).toEqual([]);
  });
});

describe("rounds and match end", () => {
  it("plays a best of 3 to a deciding third round, then closes the room", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();

    const roundOneEnd = await winRound(a, b, matchId);
    expect(roundOneEnd).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "live", targetHp: 0 },
        { type: "round_end", winnerId: aId },
        { type: "round_start", round: 2, hp: { [aId]: 3, [bId]: 3 } },
        { type: "loadout_announcement", shellCounts: { live: 6, blank: 0 } },
        { type: "turn_start", playerId: bId },
      ],
    });

    const roundTwoEnd = await winRound(b, a, matchId);
    expect(roundTwoEnd).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: bId, targetId: aId, shell: "live", targetHp: 0 },
        { type: "round_end", winnerId: bId },
        { type: "round_start", round: 3, hp: { [aId]: 3, [bId]: 3 } },
        { type: "loadout_announcement", shellCounts: { live: 6, blank: 0 } },
        { type: "turn_start", playerId: aId },
      ],
    });

    for (const [shooter, other] of [
      [a, b],
      [b, a],
      [a, b],
      [b, a],
    ]) {
      await play(shooter, other, matchId, "opponent");
    }
    const finalForB = b.next<GameUpdatesPayload>("game:updates");
    const finalForA = await shoot(a, matchId, "opponent");
    await expect(finalForB).resolves.toEqual(finalForA);

    expect(gameUpdatesSchema.safeParse(finalForA).success).toBe(true);
    expect(finalForA).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "live", targetHp: 0 },
        { type: "round_end", winnerId: aId },
        {
          type: "match_end",
          result: { kind: "completed", winnerId: aId, roundWins: { [aId]: 2, [bId]: 1 } },
        },
      ],
    });

    const aAfterEnd = a.received.length;
    const bAfterEnd = b.received.length;
    await settle();
    expect(a.eventsSince(aAfterEnd)).toEqual([]);
    expect(b.eventsSince(bAfterEnd)).toEqual([]);

    // A shot after the end finds no match: the room closed with it
    await expect(shotRefused(a, { matchId, target: "self" })).resolves.toEqual(
      gameError("ACTOR_NOT_IN_MATCH"),
    );
    await expectRoomClosed(a, b);
  });

  it("a failed mid-match shot broadcast terminates the match before the unseen turn can time out", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, matchId } = await startMatch();
    const sent = failFirstBroadcastWhere((payload) => !endsMatch(payload));

    const [forA, forB] = await Promise.all([
      shoot(a, matchId, "opponent"),
      b.next<GameUpdatesPayload>("game:updates"),
    ]);

    expect(sent[0]).toMatchObject({ turn: 2, timedOut: false });
    expect(forA).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [{ type: "match_end", result: { kind: "terminated", reason: "server_error" } }],
    });
    expect(forB).toEqual(forA);
    await expectRoomClosed(a, b);
  });

  it("a winning shot the room never heard still closes the room, and is not also terminated", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();
    await winRound(a, b, matchId); // round 2: b opens
    await play(b, a, matchId, "self"); // b 2 HP
    await play(a, b, matchId, "opponent"); // b 1 HP
    await play(b, a, matchId, "opponent"); // a 2 HP, a's turn
    const sent = failFirstBroadcastWhere(endsMatch);

    a.emit("game:shoot", { matchId, target: "opponent", turn: lastTurn(a) });
    await vi.waitFor(() => expect(sent.some(endsMatch)).toBe(true), { timeout: 2000 });
    await expectRoomClosed(a, b);

    expect(sent.filter(endsMatch), "a's win, and no server_error for it").toEqual([
      {
        matchId,
        turn: null,
        turnRemainingMs: null,
        timedOut: false,
        updates: [
          { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "live", targetHp: 0 },
          { type: "round_end", winnerId: aId },
          {
            type: "match_end",
            result: { kind: "completed", winnerId: aId, roundWins: { [aId]: 2, [bId]: 0 } },
          },
        ],
      },
    ]);
  });

  it("terminates with server_error and closes the room when the dealer throws during a shot", async () => {
    const failingOnReload: DealerFactory = (): Dealer => {
      let deals = 0;
      return {
        dealLoadout: () => {
          deals += 1;
          if (deals === 1) {
            return ["blank", "blank"];
          }
          throw new Error("reload dealer failure");
        },
        roll: () => 0,
      };
    };
    await restartApp({ dealerFactory: failingOnReload });
    const { a, b, matchId } = await startMatch();

    await play(a, b, matchId, "self");

    const forB = b.next<GameUpdatesPayload>("game:updates");
    const forA = await shoot(a, matchId, "self");
    await expect(forB).resolves.toEqual(forA);

    expect(gameUpdatesSchema.safeParse(forA).success).toBe(true);
    expect(forA).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await expectRoomClosed(a, b);
  });
});

// The turn time a payload says is left, failing the test when the clock is stopped or frozen
function requireTurnRemainingMs(payload: { turnRemainingMs: number | null }): number {
  if (payload.turnRemainingMs === null) {
    throw new Error("Expected turnRemainingMs");
  }
  return payload.turnRemainingMs;
}

describe("away budget", () => {
  // An away budget no test outlasts, for tests that take steps while a player is away: the
  // 150 ms of TEST_CLOCK could run out between two of them on a slow runner
  const PATIENT_CLOCK: MatchClockConfig = { ...TEST_CLOCK, awayBudgetMs: 10_000 };

  function disconnected(player: TestPlayer) {
    return player.next<GamePlayerDisconnectedPayload>("game:player_disconnected");
  }

  // Connects a new socket for userId and resolves once `stayer` heard the reconnect and the
  // new socket has its own two events (the snapshot, then player_reconnected): they arrive on
  // two sockets, in no fixed order
  async function reconnect(stayer: TestPlayer, userId: string) {
    const heard = stayer.next<GamePlayerReconnectedPayload>("game:player_reconnected");
    const player = await connect(userId);
    const payload = await heard;
    await player.waitFor(() => player.received.length >= 2, "the snapshot and game:player_reconnected");
    return { player, payload };
  }

  // `leaver` drops with no away time left: `stayer` wins by forfeit at once, with no pause
  // announced first
  async function expectForfeitWithoutPause(
    stayer: TestPlayer,
    leaver: TestPlayer,
    matchId: string,
    winnerId: string,
  ) {
    const mark = stayer.received.length;
    const ended = stayer.next<GameUpdatesPayload>("game:updates");
    leaver.disconnect();
    await expect(ended).resolves.toMatchObject({
      matchId,
      updates: [{ type: "match_end", result: { kind: "forfeit", winnerId } }],
    });
    expect(stayer.eventsSince(mark), "no pause first").not.toContain("game:player_disconnected");
  }

  it("a lost connection mid-match pauses the match and tells the room", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, bId, matchId } = await startMatch();
    const mark = a.received.length;

    const paused = disconnected(a);
    b.disconnect();

    const payload = await paused;
    expect(gamePlayerDisconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({ matchId, userId: bId });
    expect(payload.remainingMs, "the whole budget").toBe(PATIENT_CLOCK.awayBudgetMs);
    await settle();
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected"]);
  });

  it("refuses shots while paused, telling only the sender", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, matchId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const outsider = await connect();
    const markA = a.received.length;
    const markOutsider = outsider.received.length;

    await expect(shotRefused(a, { matchId, target: "self" })).resolves.toEqual(
      gameError("MATCH_PAUSED"),
    );

    await settle();
    expect(a.eventsSince(markA)).toEqual(["game:error"]);
    expect(outsider.eventsSince(markOutsider)).toEqual([]);
  });

  it("forfeits once the deadline passes, preserving roundWins and closing the room", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();
    await winRound(a, b, matchId);
    const mark = a.received.length;
    const logs = vi.spyOn(Logger.prototype, "log");

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();

    const payload = await ended;
    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: aId, roundWins: { [aId]: 1, [bId]: 0 } },
        },
      ],
    });
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected", "game:updates"]);
    expect(logs, "the budget forfeit is logged apart from a leave").toHaveBeenCalledWith(
      `Match ${matchId} in room room-1: ${bId} ran out of away time`,
    );
    await expect(createRoom(a, "room-1")).resolves.toBeDefined();
  });

  it("a new socket of the same user takes the seat back and resumes with game:snapshot", async () => {
    await restartApp({ dealerFactory: scripted([["live", "blank", "blank", "blank"]], 0), clock: PATIENT_CLOCK });
    const { a, b, aId, bId, matchId } = await startMatch();
    await play(a, b, matchId, "opponent");
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    const { player: b2, payload } = await reconnect(a, bId);

    expect(gamePlayerReconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({ matchId, userId: bId, turnRemainingMs: expect.any(Number) });

    const expectedSnapshot: RunningMatchSnapshot = {
      status: "running",
      players: [aId, bId],
      maxRounds: 3,
      startingHp: 3,
      round: 1,
      roundWins: { [aId]: 0, [bId]: 0 },
      hp: { [aId]: 3, [bId]: 2 },
      turnId: bId,
      shellCounts: { live: 0, blank: 3 },
    };
    // The returning socket first gets the snapshot, then hears the room's news like everyone else
    expect(b2.received).toEqual([
      {
        event: "game:snapshot",
        payload: { matchId, roomId: "room-1", snapshot: expectedSnapshot, turn: expect.any(Number), turnRemainingMs: expect.any(Number) },
      },
      { event: "game:player_reconnected", payload },
    ]);
    const snapshotPayload = b2.received[0].payload as GameSnapshotPayload;
    expect(gameSnapshotSchema.safeParse(snapshotPayload).success).toBe(true);
    expect(Object.keys(snapshotPayload.snapshot).sort()).toEqual(
      Object.keys(runningMatchSnapshotSchema.shape).sort(),
    );
    expectNoPrivateEngineFields(snapshotPayload);

    // The match goes on: it is b's turn
    const forA = a.next<GameUpdatesPayload>("game:updates");
    const batch = await shoot(b2, matchId, "opponent");
    await expect(forA).resolves.toEqual(batch);
    expect(batch).toEqual({
      matchId,
      turn: expect.any(Number),
      turnRemainingMs: expect.any(Number),
      timedOut: false,
      updates: [
        { type: "shot_outcome", shooterId: bId, targetId: aId, shell: "blank", targetHp: 3 },
        { type: "turn_start", playerId: aId },
      ],
    });
  });

  it("reconnecting in round 2 resumes the new round", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: PATIENT_CLOCK });
    const { a, b, aId, bId, matchId } = await startMatch();
    await winRound(a, b, matchId);
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    const { player: b2 } = await reconnect(a, bId);

    expect(b2.received[0]).toEqual({
      event: "game:snapshot",
      payload: {
        matchId,
        roomId: "room-1",
        turn: expect.any(Number),
        turnRemainingMs: expect.any(Number),
        snapshot: {
          status: "running",
          players: [aId, bId],
          maxRounds: 3,
          startingHp: 3,
          round: 2,
          roundWins: { [aId]: 1, [bId]: 0 },
          hp: { [aId]: 3, [bId]: 3 },
          turnId: bId,
          shellCounts: { live: 6, blank: 0 },
        },
      },
    });
    const batch = await play(b2, a, matchId, "opponent");
    expect(batch.updates[0]).toEqual({
      type: "shot_outcome",
      shooterId: bId,
      targetId: aId,
      shell: "live",
      targetHp: 2,
    });
  });

  it("the returning socket owns the seat", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, aId, bId, matchId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const reconnected = a.next("game:player_reconnected");
    const b2 = await connect(bId);
    await reconnected;

    const ended = a.next<GameUpdatesPayload>("game:updates");
    await b2.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    await expect(ended).resolves.toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: aId, roundWins: { [aId]: 0, [bId]: 0 } },
        },
      ],
    });
  });

  it("a socket connecting after the deadline gets nothing from the old match", async () => {
    const { a, b, bId } = await startMatch();
    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();
    await ended;

    const late = await connect(bId);
    await settle();

    expect(late.eventsSince(0)).toEqual([]);
    await expect(createRoom(late, "room-1")).resolves.toBeDefined();
  });

  it("a reconnect at the away deadline forfeits before reseating, even with the timer pending", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const time = vi.spyOn(performance, "now").mockReturnValue(0);
    const { a, b, aId, bId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    // Move only the server's clock. The real away timer has not fired.
    time.mockReturnValue(10_000);
    const ended = a.next<GameUpdatesPayload>("game:updates");
    const late = await connect(bId);
    await expect(ended).resolves.toMatchObject({
      updates: [{ type: "match_end", result: { kind: "forfeit", winnerId: aId } }],
    });
    await expectRoomClosed(a, late);
    expect(late.eventsSince(0)).not.toContain("game:snapshot");
    expect(late.eventsSince(0)).not.toContain("game:player_reconnected");
  });

  it("leaving after the other player's away deadline cannot give that player the win", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const time = vi.spyOn(performance, "now").mockReturnValue(0);
    const { a, b, aId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    time.mockReturnValue(10_001);
    const mark = a.received.length;
    a.emit("lobby:leave_room", { roomId: "room-1" });
    const first = await a.waitFor(() => a.received[mark], "the result of leaving");
    expect(first).toMatchObject({
      event: "game:updates",
      payload: { updates: [{ type: "match_end", result: { kind: "forfeit", winnerId: aId } }] },
    });
  });

  it("both players away: the first deadline ends the match, and the second seat never comes back", async () => {
    // a's one quick return costs nearly the whole budget, so a's next drop runs out long before b's
    await restartApp({ clock: { ...PATIENT_CLOCK, minAwayChargeMs: 9_900 } });
    const { a, b, aId, bId } = await startMatch();
    const aAway = disconnected(b);
    a.disconnect();
    await aAway;
    const { player: a2 } = await reconnect(b, aId);
    const logs = vi.spyOn(Logger.prototype, "log");

    const aAgain = disconnected(b);
    a2.disconnect();
    await aAgain; // 100 ms left for a
    b.disconnect(); // the whole budget for b
    await vi.waitFor(() => expect(logs).toHaveBeenCalledWith("Room room-1 closed"), { timeout: 2000 });

    // The room's id takes a new match; then b's user comes back, long before b's old deadline
    const next = await startMatch("room-1");
    const marks = [next.a.received.length, next.b.received.length];
    const late = await connect(bId);
    await settle();

    expect(late.eventsSince(0)).toEqual([]);
    expect(next.a.eventsSince(marks[0])).toEqual([]);
    expect(next.b.eventsSince(marks[1])).toEqual([]);
  });

  it("leaving while the opponent is away forfeits immediately and closes the room", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, bId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const mark = a.received.length;

    await a.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    const late = await connect(bId);
    await settle();

    // The away player wins; the leaver hears only room_left
    expect(a.eventsSince(mark)).toEqual(["lobby:room_left"]);
    expect(late.eventsSince(0)).toEqual([]);
    // The room closed with the match, so b's user is unseated and room-1 is free
    await expect(createRoom(late, "room-1")).resolves.toBeDefined();
  });

  it("a returning socket hears that the other player is still away, with their deadline", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, aId, matchId } = await startMatch();
    const bAway = disconnected(a);
    b.disconnect();
    const bPayload = await bAway;

    a.disconnect();
    await settle(20);
    const a2 = await connect(aId);
    await a2.waitFor(() => a2.received.length >= 3, "the snapshot and both announcements");

    expect(a2.received.map((r) => r.event)).toEqual([
      "game:snapshot",
      "game:player_disconnected",
      "game:player_reconnected",
    ]);
    expect(gameSnapshotSchema.safeParse(a2.received[0].payload).success).toBe(true);
    // b's time left now, not what the room heard when b dropped: a countdown stays honest
    const replayed = a2.received[1].payload as GamePlayerDisconnectedPayload;
    expect(replayed).toMatchObject({ matchId, userId: bPayload.userId });
    expect(replayed.remainingMs, "less than at the drop").toBeLessThan(bPayload.remainingMs);
    expect(replayed.remainingMs).toBeGreaterThan(0);
    await expect(shotRefused(a2, { matchId, target: "self" })).resolves.toEqual(
      gameError("MATCH_PAUSED"),
    );
  });

  it("while the other player is still away, a returning player sees no deadline", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, aId } = await startMatch();
    const bAway = disconnected(a);
    b.disconnect();
    await bAway;
    a.disconnect();
    await settle(20);

    const a2 = await connect(aId);
    await a2.waitFor(() => a2.received.length >= 3, "the snapshot and both announcements");

    const [snapshot, , reconnected] = a2.received;
    expect((snapshot.payload as GameSnapshotPayload).turnRemainingMs, "snapshot").toBeNull();
    expect(reconnected.event).toBe("game:player_reconnected");
    expect((reconnected.payload as GamePlayerReconnectedPayload).turnRemainingMs, "reconnected").toBeNull();
  });

  it("a stand-in takeover neither freezes the clock nor uses the budget", async () => {
    // Any pass through the away budget would cost at least this much of it
    const clock = { ...PATIENT_CLOCK, minAwayChargeMs: 1_000 };
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock });
    const { a, b, aId, matchId } = await startMatch();
    const shot = requireTurnRemainingMs(await play(a, b, matchId, "opponent"));
    const lateTab = await connect(aId);
    await settle(20);

    const resumed = b.next<GamePlayerReconnectedPayload>("game:player_reconnected");
    a.disconnect();
    expect(requireTurnRemainingMs(await resumed), "the clock kept running, no fresh turn").toBeLessThan(shot);

    const announced = disconnected(b);
    lateTab.disconnect();
    expect((await announced).remainingMs, "the full budget").toBe(clock.awayBudgetMs);
  });

  it("a stand-in sees the timeout resolved before its snapshot at the turn deadline", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const time = vi.spyOn(performance, "now").mockReturnValue(0);
    const { a, aId, bId } = await startMatch();
    const tab = await connect(aId);

    time.mockReturnValue(12_000);
    const snapshot = tab.next<GameSnapshotPayload>("game:snapshot");
    a.disconnect();
    await expect(snapshot).resolves.toMatchObject({
      turn: 2,
      turnRemainingMs: 10_000,
      snapshot: { turnId: bId, hp: { [aId]: 2 } },
    });
  });

  it("a drop with no away time left forfeits at once, without pausing the match", async () => {
    // Every drop costs the whole budget, so one quick drop and return uses it up
    await restartApp({ clock: { ...PATIENT_CLOCK, minAwayChargeMs: PATIENT_CLOCK.awayBudgetMs } });
    const { a, b, aId, bId, matchId } = await startMatch();
    const first = disconnected(a);
    b.disconnect();
    await first;
    const { player: b2 } = await reconnect(a, bId);

    await expectForfeitWithoutPause(a, b2, matchId, aId);
  });

  it("an error while starting the away timer ends the match with server_error", async () => {
    const { a, b, matchId } = await startMatch();
    vi.spyOn(MatchClock.prototype, "startAway").mockImplementation(() => {
      throw new Error("away boom");
    });

    const terminated = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();

    await expect(terminated).resolves.toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [{ type: "match_end", result: { kind: "terminated", reason: "server_error" } }],
    });
  });

  it("notifies the opponent with server_error and closes the room if snapshot generation fails on reconnect", async () => {
    await restartApp({ clock: PATIENT_CLOCK });
    const { a, b, bId, matchId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const markA = a.received.length;

    const snapshotSpy = vi.spyOn(GameEngine.prototype, "snapshot").mockImplementation(() => {
      throw new Error("snapshot boom");
    });

    const terminatedForA = a.next<GameUpdatesPayload>("game:updates");
    const b2 = await connect(bId);
    const payload = await terminatedForA;
    snapshotSpy.mockRestore();

    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle();
    expect(a.eventsSince(markA)).toEqual(["game:updates"]);
    await expectRoomClosed(a, b2, "room-1");
  });

  it("notifies the opponent with server_error and closes the room if snapshot generation fails on stand-in takeover", async () => {
    const { a, b, aId, matchId } = await startMatch();
    const lateTab = await connect(aId);
    await settle(20);
    const markB = b.received.length;

    const snapshotSpy = vi.spyOn(GameEngine.prototype, "snapshot").mockImplementationOnce(() => {
      throw new Error("stand-in snapshot boom");
    });

    const terminatedForB = b.next<GameUpdatesPayload>("game:updates");
    const terminatedForStandIn = lateTab.next<GameUpdatesPayload>("game:updates");
    a.disconnect();

    const [payloadForB, payloadForStandIn] = await Promise.all([
      terminatedForB,
      terminatedForStandIn,
    ]);
    snapshotSpy.mockRestore();

    const expected: GameUpdatesPayload = {
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    };
    expect(gameUpdatesSchema.safeParse(payloadForB).success).toBe(true);
    expect(payloadForB).toEqual(expected);
    expect(payloadForStandIn).toEqual(expected);

    await settle(TEST_AWAY_BUDGET_MS * 2);
    expect(b.eventsSince(markB)).toEqual(["game:updates"]);
    await expectRoomClosed(b, lateTab, "room-1");
  });

  it("notifies the remaining player with server_error and closes the room if forfeit throws on explicit leave", async () => {
    const { a, b, matchId } = await startMatch();
    await settle(20);
    const markA = a.received.length;

    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit").mockImplementation(() => {
      throw new Error("forfeit boom");
    });
    const logs = vi.spyOn(Logger.prototype, "log");

    const terminatedForA = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    const payload = await terminatedForA;
    forfeitSpy.mockRestore();

    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(
      logs.mock.calls.filter(([message]) => message === "Room room-1 closed"),
      "closed once, by the abort",
    ).toHaveLength(1);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle(TEST_AWAY_BUDGET_MS * 2);
    expect(a.eventsSince(markA)).toEqual(["game:updates"]);
    await expectRoomClosed(a, b, "room-1");
  });

  it("sends server_error and closes the room if forfeit throws when the away budget runs out", async () => {
    const { a, b, matchId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const markA = a.received.length;

    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit").mockImplementation(() => {
      throw new Error("away budget forfeit failed");
    });

    const terminatedForA = a.next<GameUpdatesPayload>("game:updates");
    const payload = await terminatedForA;
    forfeitSpy.mockRestore();

    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle(TEST_AWAY_BUDGET_MS * 2);
    expect(a.eventsSince(markA)).toEqual(["game:updates"]);
    await expect(createRoom(a, "room-1")).resolves.toBeDefined();
  });
});

describe("turn clock", () => {
  it("the opening batch carries the first turn's time, the same for both players", async () => {
    const { updatesForA, updatesForB } = await startMatch();

    expect(updatesForA.timedOut, "timedOut").toBe(false);
    expect(requireTurnRemainingMs(updatesForA)).toBeGreaterThan(0);
    expect(updatesForB.turnRemainingMs, "same for both").toBe(updatesForA.turnRemainingMs);
  });

  it("the match-ending batch has no deadline", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, matchId } = await startMatch();

    await winRound(a, b, matchId);
    await winRound(b, a, matchId);
    const final = await winRound(a, b, matchId);

    expect(final.updates.at(-1)?.type, "match over").toBe("match_end");
    expect(final.turnRemainingMs).toBeNull();
    expect(final.timedOut).toBe(false);
  });

  it("game:snapshot and game:player_reconnected carry the running deadline", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const { a, b, aId, matchId } = await startMatch();
    const shotPayload = await play(a, b, matchId, "opponent"); // b's turn now
    const shot = requireTurnRemainingMs(shotPayload);
    const lateTab = await connect(aId);
    await settle(20);

    const resumed = b.next<GamePlayerReconnectedPayload>("game:player_reconnected");
    a.disconnect();
    await resumed;
    await lateTab.waitFor(() => lateTab.received.length >= 2, "the snapshot and game:player_reconnected");

    const [snapshot, reconnected] = lateTab.received;
    expect(snapshot.event).toBe("game:snapshot");
    const snapshotLeft = requireTurnRemainingMs(snapshot.payload as GameSnapshotPayload);
    expect(snapshotLeft, "the running turn's time, no fresh turn").toBeLessThan(shot);
    expect((snapshot.payload as GameSnapshotPayload).turn, "the snapshot's turn").toBe(shotPayload.turn);
    expect(reconnected.event).toBe("game:player_reconnected");
    expect(requireTurnRemainingMs(reconnected.payload as GamePlayerReconnectedPayload), "same as the snapshot").toBe(
      snapshotLeft,
    );
  });
});

describe("turn timeouts", () => {
  // For tests that need a few round trips inside one turn: room for a slow runner
  const ROOMY_CLOCK: MatchClockConfig = { ...FAST_CLOCK, turnMs: 400 };

  // Waits until `player` has received `count` game:updates batches after `mark`, and returns them
  async function batches(player: TestPlayer, mark: number, count: number): Promise<GameUpdatesPayload[]> {
    const since = () =>
      player.received
        .slice(mark)
        .filter((r) => r.event === "game:updates")
        .map((r) => r.payload as GameUpdatesPayload);
    await player.waitFor(() => since().length >= count, `${count} game:updates batches`);
    return since().slice(0, count);
  }

  // batches() for both players, for a test that plays a shot next: a player whose copy of the
  // last batch is still on its way would send a turn that is over, or take that late batch for
  // the next shot's. Returns a's batches.
  async function bothBatches(
    [a, b]: [TestPlayer, TestPlayer],
    [markA, markB]: [number, number],
    count: number,
  ): Promise<GameUpdatesPayload[]> {
    const [forA] = await Promise.all([batches(a, markA, count), batches(b, markB, count)]);
    return forA;
  }

  function forfeitOf(loserId: string, winnerId: string) {
    return {
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId, roundWins: { [loserId]: 0, [winnerId]: 0 } },
        },
      ],
      turn: null,
      turnRemainingMs: null,
      timedOut: false,
    };
  }

  it("a timeout shoots the player on turn at themselves", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: FAST_CLOCK });
    const { a, b, aId, bId } = await startMatch();
    const markA = a.received.length;
    const markB = b.received.length;

    const [forA] = await batches(a, markA, 1);
    const [forB] = await batches(b, markB, 1);

    expect(forB, "same batch for both").toEqual(forA);
    expect(forA.timedOut).toBe(true);
    expect(forA.updates).toEqual([
      { type: "shot_outcome", shooterId: aId, targetId: aId, shell: "live", targetHp: 2 },
      { type: "turn_start", playerId: bId },
    ]);
  });

  it("a second timeout in a row forfeits, without firing", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: FAST_CLOCK });
    const { a, b, aId, bId } = await startMatch();
    const mark = a.received.length;

    const [aTimeout, bTimeout, ended] = await batches(a, mark, 3);

    expect(aTimeout.timedOut, "a's timeout").toBe(true);
    expect(aTimeout.updates[0]).toMatchObject({ shooterId: aId, targetId: aId });
    expect(bTimeout.timedOut, "b's timeout").toBe(true);
    expect(bTimeout.updates[0]).toMatchObject({ shooterId: bId, targetId: bId });
    expect(ended).toMatchObject(forfeitOf(aId, bId));
    expect(ended.updates, "no shot on the second timeout").toHaveLength(1);
    await expectRoomClosed(a, b);
  });

  it("a timeout forfeit the room never heard still closes the room, and is not also terminated", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: FAST_CLOCK });
    const sent = failFirstBroadcastWhere(endsMatch);
    const { a, b, aId, bId } = await startMatch();

    await vi.waitFor(() => expect(sent.some(endsMatch)).toBe(true), { timeout: 2000 });
    await expectRoomClosed(a, b);

    expect(sent.filter(endsMatch), "the forfeit, and no server_error for a match a player won").toEqual([
      expect.objectContaining(forfeitOf(aId, bId)),
    ]);
  });

  it("a match-ending timeout shot the room never heard still closes the room, and is not also terminated", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 1), clock: ROOMY_CLOCK });
    const sent = failFirstBroadcastWhere(endsMatch);
    const { a, b, aId, bId, matchId } = await startMatch();
    await winRound(b, a, matchId); // round 2: a opens
    await play(a, b, matchId, "self"); // a 2 HP, and no timeouts in a row
    await play(b, a, matchId, "opponent"); // a 1 HP, a's turn: the timeout shot kills a

    await vi.waitFor(() => expect(sent.some(endsMatch)).toBe(true), { timeout: 2000 });
    await expectRoomClosed(a, b);

    expect(sent.filter(endsMatch), "b's win, and no server_error for it").toEqual([
      {
        matchId,
        turn: null,
        turnRemainingMs: null,
        timedOut: true,
        updates: [
          { type: "shot_outcome", shooterId: aId, targetId: aId, shell: "live", targetHp: 0 },
          { type: "round_end", winnerId: bId },
          {
            type: "match_end",
            result: { kind: "completed", winnerId: bId, roundWins: { [aId]: 0, [bId]: 2 } },
          },
        ],
      },
    ]);
  });

  it("the opponent's shot between two timeouts does not reset the count", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: ROOMY_CLOCK });
    const { a, b, aId, bId, matchId } = await startMatch();
    const marks: [number, number] = [a.received.length, b.received.length];

    await bothBatches([a, b], marks, 1); // a times out, b's turn
    await play(b, a, matchId, "opponent"); // a's turn again
    const [, , ended] = await batches(a, marks[0], 3);

    expect(ended).toMatchObject(forfeitOf(aId, bId));
  });

  it("a new round does not reset the count", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: ROOMY_CLOCK });
    const { a, b, aId, bId, matchId } = await startMatch();
    await play(a, b, matchId, "self"); // a's own shot: a 2 HP, b's turn
    await play(b, a, matchId, "opponent"); // a 1 HP, a's turn
    const marks: [number, number] = [a.received.length, b.received.length];

    const [roundEnd] = await bothBatches([a, b], marks, 1); // a times out on a live shell and loses round 1
    expect(roundEnd.timedOut).toBe(true);
    expect(roundEnd.updates.map((u) => u.type)).toContain("round_start");
    await play(b, a, matchId, "opponent"); // round 2, b opens: a's turn
    const [, , ended] = await batches(a, marks[0], 3); // a's timeout, b's shot, then a's second timeout

    expect(ended).toMatchObject({
      updates: [
        { type: "match_end", result: { kind: "forfeit", winnerId: bId, roundWins: { [aId]: 0, [bId]: 1 } } },
      ],
    });
  });

  it("a timed-out blank keeps the turn, and the next timeout forfeits", async () => {
    await restartApp({ dealerFactory: scripted([["blank", "blank", "blank"]], 0), clock: FAST_CLOCK });
    const { a, aId, bId } = await startMatch();
    const mark = a.received.length;

    const [timeout, ended] = await batches(a, mark, 2);

    expect(timeout.timedOut).toBe(true);
    expect(timeout.updates.at(-1), "a keeps the turn").toEqual({ type: "turn_start", playerId: aId });
    expect(ended).toMatchObject(forfeitOf(aId, bId));
  });

  it("shots at expired deadlines cannot replace the timeout shot or the next forfeit", async () => {
    await restartApp({ dealerFactory: scripted([["blank", "live"]], 0) });
    const time = vi.spyOn(performance, "now").mockReturnValue(0);
    const { a, b, aId, bId, matchId } = await startMatch();

    // Both clicks reach the gateway before their respective timer callbacks.
    time.mockReturnValue(12_000);
    const first = await play(a, b, matchId, "opponent");
    expect(first).toMatchObject({
      timedOut: true,
      turn: 2,
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: aId, shell: "blank" },
        { type: "turn_start", playerId: aId },
      ],
    });

    time.mockReturnValue(22_001);
    const ended = await play(a, b, matchId, "opponent");
    expect(ended).toMatchObject(forfeitOf(aId, bId));
    await expectRoomClosed(a, b);
  });

  it("the player's own shot resets the count", async () => {
    await restartApp({
      dealerFactory: scripted([Array<Shell>(6).fill("blank")], 0),
      clock: ROOMY_CLOCK,
    });
    const { a, b, aId, matchId } = await startMatch();
    const marks: [number, number] = [a.received.length, b.received.length];

    await bothBatches([a, b], marks, 1); // a times out on a blank and keeps the turn
    await play(a, b, matchId, "opponent"); // a's own shot, b's turn
    await play(b, a, matchId, "opponent"); // a's turn again
    const [, , , timeout] = await batches(a, marks[0], 4);

    expect(timeout.timedOut, "a timeout, not a forfeit").toBe(true);
    expect(timeout.updates[0]).toMatchObject({ shooterId: aId, targetId: aId });
  });

  it("an own shot after a timed-out live shell is refused", async () => {
    // b's turn must not run out too before the refusal comes back
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: ROOMY_CLOCK });
    const { a, matchId } = await startMatch();
    const mark = a.received.length;

    await batches(a, mark, 1); // the turn passed to b

    await expect(shotRefused(a, { matchId, target: "opponent" })).resolves.toEqual(
      gameError("NOT_YOUR_TURN"),
    );
  });

  it("a turn timer never fires into a later match in the same room", async () => {
    // The first match must end before its own timer: half a roomy turn for the leave to land
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: ROOMY_CLOCK });
    const first = await startMatch("room-1");
    await settle(ROOMY_CLOCK.turnMs / 2);
    const forfeited = first.b.next<GameUpdatesPayload>("game:updates");
    first.a.emit("lobby:leave_room", { roomId: "room-1" });
    await forfeited;

    // The server starts the clock before either client receives the opening batch.
    const started = performance.now();
    const second = await startMatch("room-1");
    const mark = second.a.received.length;
    const [timeout] = await batches(second.a, mark, 1);

    expect(timeout.matchId, "the new match").toBe(second.matchId);
    expect(performance.now() - started, "the new match's full turn").toBeGreaterThanOrEqual(
      ROOMY_CLOCK.turnMs - 20,
    );
  });
});


describe("turn numbers", () => {
  it("numbers every turn, a turn kept by a blank included, and ends with null", async () => {
    await restartApp({ dealerFactory: scripted([["blank", "live", "live"]], 0) });
    const { a, b, matchId, updatesForA } = await startMatch();

    const kept = await play(a, b, matchId, "self"); // blank: a keeps the turn
    const passed = await play(a, b, matchId, "opponent"); // live: b's turn
    const ended = b.next<GameUpdatesPayload>("game:updates");
    a.emit("lobby:leave_room", { roomId: "room-1" });

    expect(updatesForA.turn, "the opening turn").toBe(1);
    expect(kept.turn, "a kept turn is a new turn").toBe(2);
    expect(passed.turn).toBe(3);
    await expect(ended).resolves.toMatchObject({ turn: null });
  });

  it("refuses a shot sent for a turn that is over, without firing it", async () => {
    await restartApp({ dealerFactory: scripted([["blank", "live", "live"]], 0) });
    const { a, b, matchId } = await startMatch();
    await play(a, b, matchId, "self"); // turn 2, still a's
    const markB = b.received.length;

    await expect(shotRefused(a, { matchId, target: "opponent", turn: 1 })).resolves.toEqual(
      gameError("TURN_OVER"),
    );

    await settle(30);
    expect(b.eventsSince(markB), "nothing fired").toEqual([]);
  });

  it("a click sent before a timeout does not fire into the turn the timed-out blank kept", async () => {
    await restartApp({
      dealerFactory: scripted([["blank", "live", "live"]], 0),
      clock: { turnMs: 400, roundHeadStartMs: 0, awayBudgetMs: 150, minAwayChargeMs: 0 },
    });
    const { a, b, bId, matchId, updatesForA } = await startMatch();
    const clickedFor = updatesForA.turn; // a clicks "self" for turn 1 ...
    const [timedOut] = await Promise.all([
      a.next<GameUpdatesPayload>("game:updates"), // ... as the timeout fires
      b.next<GameUpdatesPayload>("game:updates"),
    ]);
    const markB = b.received.length;

    await expect(shotRefused(a, { matchId, target: "self", turn: clickedFor })).resolves.toEqual(
      gameError("TURN_OVER"),
    );

    expect(timedOut).toMatchObject({ timedOut: true, turn: 2 });
    await settle(30);
    expect(b.eventsSince(markB), "the live shell is still in the chamber").toEqual([]);
    const shot = await play(a, b, matchId, "opponent");
    expect(shot.updates[0]).toMatchObject({ targetId: bId, shell: "live" });
  });
});

describe("server lifecycle", () => {
  it("notices a dead connection within 9 s, well inside a turn", () => {
    const { server } = app.get(GameGateway);
    const { opts } = server.engine as unknown as { opts: { pingInterval: number; pingTimeout: number } };

    expect(opts.pingInterval + opts.pingTimeout).toBeLessThanOrEqual(9_000);
    expect(opts).toMatchObject({ pingInterval: 5_000, pingTimeout: 4_000 });
  });

  it("closing the app mid-match starts no away timer", async () => {
    // A budget no other timer uses, so the spy can tell an away timer apart
    const awayBudgetMs = 4_321;
    await restartApp({ clock: { turnMs: 10_000, roundHeadStartMs: 0, awayBudgetMs, minAwayChargeMs: 0 } });
    await startMatch();
    const timers = vi.spyOn(globalThis, "setTimeout");

    await app.close(); // closes the sockets after the service's onModuleDestroy
    await settle(20);

    const awayTimers = timers.mock.calls.filter(([, ms]) => ms === awayBudgetMs);
    timers.mockRestore();
    expect(awayTimers, "away timers set during shutdown").toEqual([]);
    await startApp(); // afterEach closes it
  });

  // Nest runs onModuleDestroy before it closes the sockets, so lobby events can still arrive
  it("a room created and filled while the app shuts down starts no match and no turn timer", async () => {
    // A turn length no other timer uses, so the spy can tell a turn timer apart
    const turnMs = 4_567;
    await restartApp({ clock: { turnMs, roundHeadStartMs: 0, awayBudgetMs: 10_000, minAwayChargeMs: 0 } });
    const a = await connect();
    const b = await connect();
    const timers = vi.spyOn(globalThis, "setTimeout");

    app.get(GameService).onModuleDestroy();

    await expect(refused(a, "lobby:create_room", "room-1")).resolves.toEqual({
      message: "The server is shutting down",
    });
    await expect(refused(b, "lobby:join_room", "room-1")).resolves.toEqual({
      message: "Room does not exist",
    });
    const turnTimers = timers.mock.calls.filter(([, ms]) => ms === turnMs);
    timers.mockRestore();
    expect(turnTimers, "turn timers set during shutdown").toEqual([]);
    expect(b.received.some(({ event }) => event === "game:updates"), "no match started").toBe(false);
  });
});

describe("game events (GAME_EVENTS)", () => {
  // Every batch the bus published reached both players, and nothing else did
  function expectBothReceived(log: GameEventLog, batches: MatchUpdatesEvent[], a: TestPlayer, b: TestPlayer) {
    const matchId = batches[0].match.matchId;
    expect(log.events.every(({ event }) => event.match.matchId === matchId), "only this match").toBe(true);
    expect(receivedBatches(a, matchId)).toEqual(publishedBatches(batches));
    expect(receivedBatches(b, matchId)).toEqual(publishedBatches(batches));
  }

  function forfeitBy(loserId: string, winnerId: string) {
    return { kind: "forfeit", winnerId, roundWins: { [loserId]: 0, [winnerId]: 0 } };
  }

  const serverError = { kind: "terminated", reason: "server_error" };

  it("a match played to the end: matchStarted, every batch the room got, then matchEnded with the win", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();
    await winRound(a, b, matchId); // round 2: b opens
    await play(b, a, matchId, "self"); // b 2 HP
    await play(a, b, matchId, "opponent"); // b 1 HP
    await play(b, a, matchId, "opponent"); // a 2 HP, a's turn
    const final = await play(a, b, matchId, "opponent");
    expect(endsMatch(final)).toBe(true);

    const { started, batches, ended } = await expectLifecycle(log, matchId);
    expect(started).toEqual({
      match: { matchId, roomId: "room-1", players: [aId, bId], startedAt: expect.any(Date) },
      seed: null,
    });
    expect(ended.result).toEqual({ kind: "completed", winnerId: aId, roundWins: { [aId]: 2, [bId]: 0 } });
    expect(batches.every(({ timedOut }) => !timedOut)).toBe(true);
    expectBothReceived(log, batches, a, b);
  });

  it("matchStarted carries the dealer's seed, which stays off the wire", async () => {
    await restartApp({ dealerFactory: () => new RandomDealer({ seed: 1234 }) });
    const log = GameEventLog.of(app);
    const { matchId, updatesForA } = await startMatch();

    await vi.waitFor(() => expect(log.kinds(matchId)).toEqual(["matchStarted", "matchUpdates"]));
    expect(log.events[0]).toMatchObject({ kind: "matchStarted", event: { seed: 1234 } });
    expectNoPrivateEngineFields(updatesForA);
  });

  it("a player leaving mid-match: matchEnded with the forfeit", async () => {
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();

    const ended = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    await ended;

    const lifecycle = await expectLifecycle(log, matchId);
    expect(lifecycle.ended.result).toEqual(forfeitBy(bId, aId));
    expect(receivedBatches(a, matchId)).toEqual(publishedBatches(lifecycle.batches));
    expect(receivedBatches(b, matchId), "the leaver missed only the forfeit").toEqual(
      publishedBatches(lifecycle.batches.slice(0, -1)),
    );
  });

  it("an away budget running out: matchEnded with the forfeit", async () => {
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();
    await ended;

    const lifecycle = await expectLifecycle(log, matchId);
    expect(lifecycle.ended.result).toEqual(forfeitBy(bId, aId));
    expect(lifecycle.ended.durationMs, "the away budget passed").toBeGreaterThanOrEqual(TEST_AWAY_BUDGET_MS - 20);
    expect(receivedBatches(a, matchId)).toEqual(publishedBatches(lifecycle.batches));
  });

  it("a drop with no away time left: matchEnded with the forfeit at once", async () => {
    await restartApp({ clock: { ...TEST_CLOCK, awayBudgetMs: 0 } });
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();
    await ended;

    const lifecycle = await expectLifecycle(log, matchId);
    expect(lifecycle.ended.result).toEqual(forfeitBy(bId, aId));
    expect(receivedBatches(a, matchId)).toEqual(publishedBatches(lifecycle.batches));
  });

  it("turn timeouts: the self-shots come with timedOut, and a second timeout in a row forfeits", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: FAST_CLOCK });
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(batches.map(({ timedOut }) => timedOut)).toEqual([false, true, true, false]);
    expect(batches[1].updates[0]).toMatchObject({ type: "shot_outcome", shooterId: aId, targetId: aId });
    expect(batches[2].updates[0]).toMatchObject({ type: "shot_outcome", shooterId: bId, targetId: bId });
    expect(batches.map(({ turn }) => turn)).toEqual([1, 2, 3, null]);
    expect(ended.result).toEqual(forfeitBy(aId, bId));
    await a.waitFor(() => receivedBatches(a, matchId).length === 4, "every batch for a");
    await b.waitFor(() => receivedBatches(b, matchId).length === 4, "every batch for b");
    expectBothReceived(log, batches, a, b);
  });

  it("a dealer failing at the start: no event at all", async () => {
    await restartApp({
      dealerFactory: () => ({
        dealLoadout: () => {
          throw new Error("dealer boom");
        },
        roll: () => 0,
      }),
    });
    const log = GameEventLog.of(app);
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    const error = a.next<LobbyErrorPayload>("lobby:error");
    await joinRoom(b, "room-1");
    await error;
    await settle();

    expect(log.events).toEqual([]);
  });

  it("the opening batch failing to send: no event at all", async () => {
    const log = GameEventLog.of(app);
    const sent = failFirstBroadcastWhere(() => true);
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    const error = a.next<LobbyErrorPayload>("lobby:error");
    await joinRoom(b, "room-1");
    await expect(error).resolves.toEqual({ message: "Failed to start match" });
    await settle();

    expect(sent, "the opening batch was tried").toHaveLength(1);
    expect(log.events).toEqual([]);
    await expectRoomClosed(a, b);
  });

  it("a dealer failing mid-match: the terminating batch, then matchEnded with server_error", async () => {
    let deals = 0;
    await restartApp({
      dealerFactory: () => ({
        dealLoadout: () => {
          deals += 1;
          if (deals === 1) {
            return ["blank", "blank"];
          }
          throw new Error("reload dealer boom");
        },
        roll: () => 0,
      }),
    });
    const log = GameEventLog.of(app);
    const { a, b, matchId } = await startMatch();
    await play(a, b, matchId, "self");

    await play(a, b, matchId, "self");

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result).toEqual(serverError);
    expect(batches).toHaveLength(3);
    expectBothReceived(log, batches, a, b);
  });

  it("listeners that throw or reject don't stop the room from hearing the match or closing", async () => {
    const bus = app.get<GameEvents>(GAME_EVENTS);
    const thrown: string[] = [];
    bus.subscribe({
      matchStarted: () => {
        thrown.push("matchStarted");
        throw new Error("listener boom");
      },
      matchUpdates: () => {
        thrown.push("matchUpdates");
        throw new Error("listener boom");
      },
      matchEnded: async () => {
        thrown.push("matchEnded");
        throw new Error("async listener boom");
      },
    });
    const log = GameEventLog.of(app);
    const { a, b, aId, bId, matchId } = await startMatch();

    const ended = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    await expect(ended).resolves.toMatchObject({ updates: [{ type: "match_end" }] });

    const lifecycle = await expectLifecycle(log, matchId);
    expect(thrown).toEqual(["matchStarted", "matchUpdates", "matchUpdates", "matchEnded"]);
    expect(lifecycle.ended.result).toEqual(forfeitBy(bId, aId));
    await expectRoomClosed(a, b);
  });

  it("a match-ending batch that fails to send still goes out as matchUpdates before matchEnded", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0), clock: FAST_CLOCK });
    const log = GameEventLog.of(app);
    const sent = failFirstBroadcastWhere(endsMatch);
    const { a, b, aId, bId, matchId } = await startMatch();

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result, "the forfeit, not a server_error").toEqual(forfeitBy(aId, bId));
    expect(publishedBatches(batches.slice(-1))).toEqual([
      { updates: [{ type: "match_end", result: forfeitBy(aId, bId) }], turn: null, timedOut: false },
    ]);
    expect(sent.filter(endsMatch), "tried once, and never terminated").toHaveLength(1);
    expect(receivedBatches(a, matchId), "everything but the unsent forfeit").toEqual(
      publishedBatches(batches.slice(0, -1)),
    );
    await expectRoomClosed(a, b);
  });

  it("a mid-match batch that fails to send: it, then the terminating batch, then matchEnded with server_error", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const log = GameEventLog.of(app);
    const { a, b, matchId } = await startMatch();
    const sent = failFirstBroadcastWhere((payload) => !endsMatch(payload));

    await Promise.all([shoot(a, matchId, "opponent"), b.next<GameUpdatesPayload>("game:updates")]);

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result).toEqual(serverError);
    expect(batches).toHaveLength(3);
    expect(publishedBatches([batches[1]]), "the shot the engine committed").toEqual([
      { updates: sent[0].updates, turn: 2, timedOut: false },
    ]);
    expect(batches[2].updates).toEqual([{ type: "match_end", result: serverError }]);
    expect(receivedBatches(a, matchId), "everything but the unsent shot").toEqual(
      publishedBatches([batches[0], batches[2]]),
    );
    await expectRoomClosed(a, b);
  });

  it("every batch is sent to the room before it is published to listeners", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
    const log = GameEventLog.of(app);
    const order: string[] = [];
    const { server } = app.get(GameGateway);
    const to = server.to.bind(server);
    vi.spyOn(server, "to").mockImplementation((room) => {
      const operator = to(room);
      return new Proxy(operator, {
        get(target, key, receiver) {
          if (key !== "emit") {
            return Reflect.get(target, key, receiver);
          }
          return (event: string, ...args: unknown[]) => {
            if (event === "game:updates") {
              order.push("sent");
            }
            return target.emit(event, ...args);
          };
        },
      });
    });
    app.get<GameEvents>(GAME_EVENTS).subscribe({
      matchUpdates: () => {
        order.push("published");
      },
    });

    const { a, b, matchId } = await startMatch();
    await play(a, b, matchId, "opponent");
    vi.spyOn(MatchClock.prototype, "startAway").mockImplementation(() => {
      throw new Error("away boom");
    });
    b.disconnect();

    await expectLifecycle(log, matchId);
    expect(order, "opening batch, normal broadcast, and abort termination").toEqual([
      "sent",
      "published",
      "sent",
      "published",
      "sent",
      "published",
    ]);
    await expectRoomClosed(a, await connect());
  });

  it("a terminating batch that fails to send still goes out as matchUpdates before matchEnded", async () => {
    const log = GameEventLog.of(app);
    const { a, b, matchId } = await startMatch();
    const sent = failFirstBroadcastWhere(endsMatch);
    vi.spyOn(MatchClock.prototype, "startAway").mockImplementation(() => {
      throw new Error("away boom");
    });

    b.disconnect();

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(ended.result).toEqual(serverError);
    expect(batches).toHaveLength(2);
    expect(batches[1].updates).toEqual([{ type: "match_end", result: serverError }]);
    expect(sent.filter(endsMatch)).toHaveLength(1);
    expect(receivedBatches(a, matchId), "only the opening batch, not the unsent termination").toEqual(
      publishedBatches([batches[0]]),
    );
    await expectRoomClosed(a, await connect());
  });

  it("a match that closes without its end going out: matchEnded with server_error", async () => {
    const log = GameEventLog.of(app);
    const { a, b, matchId } = await startMatch();
    vi.spyOn(MatchClock.prototype, "startAway").mockImplementation(() => {
      throw new Error("away boom");
    });
    vi.spyOn(Match.prototype, "terminate").mockImplementation(() => {
      throw new Error("terminate boom");
    });

    b.disconnect();

    await vi.waitFor(() => expect(log.kinds(matchId)).toContain("matchEnded"));
    await settle(20);
    expect(log.kinds(matchId)).toEqual(["matchStarted", "matchUpdates", "matchEnded"]);
    expect(log.events.at(-1)).toMatchObject({ kind: "matchEnded", event: { result: serverError } });
    await expectRoomClosed(a, await connect());
  });

  it("a new match in a room that already hosted one has events of its own", async () => {
    const log = GameEventLog.of(app);
    const first = await startMatch("room-1");
    const firstEnded = first.a.next<GameUpdatesPayload>("game:updates");
    await first.b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    await firstEnded;
    const second = await startMatch("room-1");
    const secondEnded = second.a.next<GameUpdatesPayload>("game:updates");
    await second.b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    await secondEnded;

    const one = await expectLifecycle(log, first.matchId);
    const two = await expectLifecycle(log, second.matchId);
    expect(two.started.match).toMatchObject({ roomId: "room-1", players: [second.aId, second.bId] });
    expect(one.ended.result).toEqual(forfeitBy(first.bId, first.aId));
    expect(two.ended.result).toEqual(forfeitBy(second.bId, second.aId));
    expect(log.events.map(({ event }) => event.match.matchId), "the first match over before the second").toEqual([
      ...Array<string>(4).fill(first.matchId),
      ...Array<string>(4).fill(second.matchId),
    ]);
  });

  it("each match in its own room has its own events", async () => {
    const log = GameEventLog.of(app);
    const first = await startMatch("room-1");
    const second = await startMatch("room-2");

    const ended = second.b.next<GameUpdatesPayload>("game:updates");
    await second.a.send("lobby:leave_room", { roomId: "room-2" }, "lobby:room_left");
    await ended;

    const { started } = await expectLifecycle(log, second.matchId);
    expect(started.match).toMatchObject({ roomId: "room-2", players: [second.aId, second.bId] });
    expect(log.kinds(first.matchId)).toEqual(["matchStarted", "matchUpdates"]);
  });

  it("a matchStarted listener disconnecting a player with no away budget still preserves event order", async () => {
    await restartApp({ clock: { ...TEST_CLOCK, awayBudgetMs: 0 } });
    const events = app.get<GameEvents>(GAME_EVENTS);
    const server = app.get(GameGateway).server;
    events.subscribe({
      matchStarted: () => {
        for (const socket of server.sockets.sockets.values()) {
          socket.disconnect(true);
        }
      },
    });
    const log = GameEventLog.of(app);
    const { matchId } = await startMatch();

    const { batches, ended } = await expectLifecycle(log, matchId);
    expect(batches).toHaveLength(2);
    expect(batches[0].updates.at(-1)?.type).toBe("turn_start");
    expect(ended.result.kind).toBe("forfeit");
  });

  it("closeRoom still publishes matchEnded when dispose() or socketsLeave() throws", async () => {
    const log = GameEventLog.of(app);
    const first = await startMatch("room-1");
    const disposeSpy = vi.spyOn(Match.prototype, "dispose").mockImplementationOnce(() => {
      throw new Error("dispose boom");
    });

    await first.b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    const firstLifecycle = await expectLifecycle(log, first.matchId);
    expect(firstLifecycle.ended.result).toEqual(forfeitBy(first.bId, first.aId));
    expect(disposeSpy).toHaveBeenCalledOnce();

    const second = await startMatch("room-2");
    const server = app.get(GameGateway).server;
    const inSpy = vi.spyOn(server, "in").mockImplementationOnce(() => {
      throw new Error("socketsLeave boom");
    });

    await second.b.send("lobby:leave_room", { roomId: "room-2" }, "lobby:room_left");
    const secondLifecycle = await expectLifecycle(log, second.matchId);
    expect(secondLifecycle.ended.result).toEqual(forfeitBy(second.bId, second.aId));
    expect(inSpy).toHaveBeenCalledOnce();
  });

  it("closing the app mid-match sends no matchEnded", async () => {
    const log = GameEventLog.of(app);
    const { matchId } = await startMatch();

    await app.close();
    await settle(20);

    expect(log.kinds(matchId)).toEqual(["matchStarted", "matchUpdates"]);
    await startApp(); // afterEach closes it
  });
});
