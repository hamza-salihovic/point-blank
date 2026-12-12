import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import {
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  runningMatchSnapshotSchema,
  type GameErrorCode,
  type GameErrorPayload,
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
import { scriptedDealer } from "../../test/scripted-dealer";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { GameEngine, MAX_SEED, RandomDealer, type Dealer } from "./engine";
import { GameModule } from "./game.module";
import { DEALER_FACTORY, type DealerFactory } from "./game.tokens";
import { RECONNECT_GRACE_MS } from "./reconnect-grace";

// Real Socket.IO server and clients: a fresh GameModule app per test, so rooms never leak between tests
let app: INestApplication;
let url: string;
const players: TestPlayer[] = [];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Returns a fresh scripted dealer for each match started on this app
function scripted(loadouts: Shell[][], starter: 0 | 1 = 0): DealerFactory {
  return () => scriptedDealer(loadouts, starter);
}

// A short grace period, so tests stay fast
const TEST_RECONNECT_GRACE_MS = 150;

type StartAppOptions = {
  dealerFactory?: DealerFactory;
};

async function startApp(options: StartAppOptions = {}): Promise<void> {
  let builder = Test.createTestingModule({ imports: [GameModule] })
    .overrideProvider(RECONNECT_GRACE_MS)
    .useValue(TEST_RECONNECT_GRACE_MS);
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

// Resolves with the next updates batch the shooter gets
function shoot(player: TestPlayer, matchId: string, target: ShotTarget) {
  return player.send<GameUpdatesPayload>("game:shoot", { matchId, target }, "game:updates");
}

function shotRefused(player: TestPlayer, payload: unknown) {
  return player.send<GameErrorPayload>("game:shoot", payload, "game:error");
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
    expect(Object.keys(updatesForA).sort()).toEqual(["matchId", "updates"]);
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

  it("mid-match: the player who stayed wins by forfeit after the grace period", async () => {
    const { a, b, aId, bId, matchId } = await startMatch();
    const mark = a.received.length;

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();

    const payload = await ended;
    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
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

    await expect(resumed).resolves.toEqual({ matchId, userId: activeId });
    for (let waited = 0; lateTab.received.length < 2 && waited < 1000; waited += 10) {
      await settle(10);
    }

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
      { event: "game:snapshot", payload: { matchId, snapshot: expectedSnapshot } },
      { event: "game:player_reconnected", payload: { matchId, userId: activeId } },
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
    await settle(TEST_RECONNECT_GRACE_MS * 2);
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
    payload: unknown,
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
      updates: [
        { type: "shot_outcome", shooterId: aId, targetId: bId, shell: "live", targetHp: 2 },
        { type: "turn_start", playerId: bId },
      ],
    });
    expect(Object.keys(forA).sort()).toEqual(["matchId", "updates"]);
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
        { matchId, target: "opponent" },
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
        { matchId, target: "opponent" },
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
  ])("answers %s with an exception and changes nothing", async (_case, payload) => {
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

describe("reconnect grace period", () => {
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
    for (let waited = 0; player.received.length < 2 && waited < 1000; waited += 10) {
      await settle(10);
    }
    return { player, payload };
  }

  it("a lost connection mid-match pauses the match and tells the room", async () => {
    const { a, b, bId, matchId } = await startMatch();
    const mark = a.received.length;

    const paused = disconnected(a);
    b.disconnect();

    const payload = await paused;
    expect(gamePlayerDisconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({ matchId, userId: bId });
    const left = Date.parse(payload.deadline) - Date.now();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(TEST_RECONNECT_GRACE_MS);
    await settle(TEST_RECONNECT_GRACE_MS / 3);
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected"]);
  });

  it("refuses shots while paused, telling only the sender", async () => {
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

    const ended = a.next<GameUpdatesPayload>("game:updates");
    b.disconnect();

    const payload = await ended;
    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      updates: [
        {
          type: "match_end",
          result: { kind: "forfeit", winnerId: aId, roundWins: { [aId]: 1, [bId]: 0 } },
        },
      ],
    });
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected", "game:updates"]);
    await expect(createRoom(a, "room-1")).resolves.toBeDefined();
  });

  it("a new socket of the same user takes the seat back and resumes with game:snapshot", async () => {
    await restartApp({ dealerFactory: scripted([["live", "blank", "blank", "blank"]], 0) });
    const { a, b, aId, bId, matchId } = await startMatch();
    await play(a, b, matchId, "opponent");
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    const { player: b2, payload } = await reconnect(a, bId);

    expect(gamePlayerReconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({ matchId, userId: bId });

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
      { event: "game:snapshot", payload: { matchId, snapshot: expectedSnapshot } },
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
      updates: [
        { type: "shot_outcome", shooterId: bId, targetId: aId, shell: "blank", targetHp: 3 },
        { type: "turn_start", playerId: aId },
      ],
    });
    await settle(TEST_RECONNECT_GRACE_MS * 2);
    expect(
      a.received.some(
        (r) =>
          r.event === "game:updates" &&
          (r.payload as GameUpdatesPayload).updates.some((u) => u.type === "match_end"),
      ),
    ).toBe(false);
  });

  it("reconnecting in round 2 resumes the new round", async () => {
    await restartApp({ dealerFactory: scripted([sixLive], 0) });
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

  it("both players away: the first deadline ends the match, and the second seat never comes back", async () => {
    const { a, b, bId } = await startMatch();

    a.disconnect();
    await settle(TEST_RECONNECT_GRACE_MS * 0.6);
    b.disconnect();
    // a's deadline passes and ends the match while b's grace period is still running
    await settle(TEST_RECONNECT_GRACE_MS * 0.5);

    // The room closed, so its id takes a new match; then b's user comes back before b's old deadline
    const next = await startMatch("room-1");
    const marks = [next.a.received.length, next.b.received.length];
    const late = await connect(bId);
    await settle(TEST_RECONNECT_GRACE_MS);

    expect(late.eventsSince(0)).toEqual([]);
    expect(next.a.eventsSince(marks[0])).toEqual([]);
    expect(next.b.eventsSince(marks[1])).toEqual([]);
  });

  it("the stayer leaving while the other is away forfeits at once, and the grace period ends with it", async () => {
    const { a, b, bId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const mark = a.received.length;

    await a.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    const late = await connect(bId);
    await settle(TEST_RECONNECT_GRACE_MS * 2);

    // The away player wins; the leaver hears only room_left
    expect(a.eventsSince(mark)).toEqual(["lobby:room_left"]);
    expect(late.eventsSince(0)).toEqual([]);
    // The room closed with the match, so b's user is unseated and room-1 is free
    await expect(createRoom(late, "room-1")).resolves.toBeDefined();
  });

  it("a returning socket hears that the other player is still away, with their deadline", async () => {
    const { a, b, aId, matchId } = await startMatch();
    const bAway = disconnected(a);
    b.disconnect();
    const bPayload = await bAway;

    a.disconnect();
    await settle(20);
    const a2 = await connect(aId);
    for (let waited = 0; a2.received.length < 3 && waited < 1000; waited += 10) {
      await settle(10);
    }

    expect(a2.received.map((r) => r.event)).toEqual([
      "game:snapshot",
      "game:player_disconnected",
      "game:player_reconnected",
    ]);
    expect(gameSnapshotSchema.safeParse(a2.received[0].payload).success).toBe(true);
    // The same deadline the room heard when b dropped, so a countdown stays honest
    expect(a2.received[1].payload).toEqual(bPayload);
    await expect(shotRefused(a2, { matchId, target: "self" })).resolves.toEqual(
      gameError("MATCH_PAUSED"),
    );
  });

  it("dropping again starts a fresh grace period", async () => {
    const { a, b, bId } = await startMatch();
    const first = disconnected(a);
    b.disconnect();
    const firstDeadline = Date.parse((await first).deadline);

    await settle(TEST_RECONNECT_GRACE_MS / 2);
    const reconnected = a.next("game:player_reconnected");
    const b2 = await connect(bId);
    await reconnected;
    const second = disconnected(a);
    b2.disconnect();
    const secondDeadline = Date.parse((await second).deadline);
    const mark = a.received.length;

    expect(secondDeadline).toBeGreaterThan(firstDeadline);
    // Subscribe before waiting so a slow worker cannot miss the forfeit batch
    const ended = a.next<GameUpdatesPayload>("game:updates");
    // The first drop's deadline passes without a forfeit
    await settle(TEST_RECONNECT_GRACE_MS * 0.8);
    expect(a.eventsSince(mark)).toEqual([]);
    await expect(ended).resolves.toMatchObject({
      updates: [{ type: "match_end", result: { kind: "forfeit" } }],
    });
  });

  it("notifies the opponent with server_error and closes the room if snapshot generation fails on reconnect", async () => {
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
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle(TEST_RECONNECT_GRACE_MS * 2);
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

    await settle(TEST_RECONNECT_GRACE_MS * 2);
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

    const terminatedForA = a.next<GameUpdatesPayload>("game:updates");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");
    const payload = await terminatedForA;
    forfeitSpy.mockRestore();

    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle(TEST_RECONNECT_GRACE_MS * 2);
    expect(a.eventsSince(markA)).toEqual(["game:updates"]);
    await expectRoomClosed(a, b, "room-1");
  });

  it("notifies the remaining player with server_error and closes the room if forfeit throws on grace expiry", async () => {
    const { a, b, matchId } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const markA = a.received.length;

    const forfeitSpy = vi.spyOn(GameEngine.prototype, "forfeit").mockImplementation(() => {
      throw new Error("grace forfeit boom");
    });

    const terminatedForA = a.next<GameUpdatesPayload>("game:updates");
    const payload = await terminatedForA;
    forfeitSpy.mockRestore();

    expect(gameUpdatesSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId,
      updates: [
        {
          type: "match_end",
          result: { kind: "terminated", reason: "server_error" },
        },
      ],
    });

    await settle(TEST_RECONNECT_GRACE_MS * 2);
    expect(a.eventsSince(markA)).toEqual(["game:updates"]);
    await expect(createRoom(a, "room-1")).resolves.toBeDefined();
  });
});
