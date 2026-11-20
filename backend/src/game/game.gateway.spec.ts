import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import {
  gameMatchEndedSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameStateSchema,
  type GameErrorCode,
  type GameErrorPayload,
  type GameMatchEndedPayload,
  type GamePlayerDisconnectedPayload,
  type GamePlayerReconnectedPayload,
  type GameState,
  type Shell,
  type ShotTarget,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedDealer } from "../../test/scripted-dealer";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { GameModule } from "./game.module";
import { MATCH_ENGINE, type MatchEngine, type RunningMatch } from "./match-engine";
import { RECONNECT_GRACE_MS } from "./reconnect-grace";
import { ROUND_BREAK_MS } from "./round-break";
import { StubMatchEngine } from "./stub-match-engine";

// Real Socket.IO server and clients: a fresh GameModule app per test, so rooms never leak between tests
let app: INestApplication;
let url: string;
const players: TestPlayer[] = [];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The engine, and every match it creates in order, so a test can script or watch (vi.spyOn)
// the match the gateway plays
function recording(base: MatchEngine = new StubMatchEngine()) {
  const matches: RunningMatch[] = [];
  const engine: MatchEngine = {
    createMatch: (playerIds, rules) => {
      const match = base.createMatch(playerIds, rules);
      matches.push(match);
      return match;
    },
  };
  return { engine, matches };
}

// The stub engine dealing the given loadouts in order; the creator shoots first
function scripted(...loadouts: Shell[][]): StubMatchEngine {
  return new StubMatchEngine(scriptedDealer(loadouts));
}

// A short round break and grace period, so tests stay fast
const TEST_ROUND_BREAK_MS = 50;
const TEST_RECONNECT_GRACE_MS = 150;

async function startApp(engine?: MatchEngine): Promise<void> {
  let builder = Test.createTestingModule({ imports: [GameModule] })
    .overrideProvider(ROUND_BREAK_MS)
    .useValue(TEST_ROUND_BREAK_MS)
    .overrideProvider(RECONNECT_GRACE_MS)
    .useValue(TEST_RECONNECT_GRACE_MS);
  if (engine) {
    builder = builder.overrideProvider(MATCH_ENGINE).useValue(engine);
  }
  app = (await builder.compile()).createNestApplication({ logger: false });
  url = await listen(app);
}

// Signs like the app does (JWT_SECRET comes from vitest.config.ts)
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

async function restartApp(engine: MatchEngine): Promise<void> {
  await app.close();
  await startApp(engine);
}

// Resolves with the next state the shooter gets
function shoot(player: TestPlayer, matchId: string, target: ShotTarget) {
  return player.send<GameState>("game:shoot", { matchId, target }, "game:state_update");
}

function shotRefused(player: TestPlayer, payload: unknown) {
  return player.send<GameErrorPayload>("game:shoot", payload, "game:error");
}

// A game:error with this code; clients branch on the code, so its message may be reworded
function gameError(code: GameErrorCode) {
  return { code, message: expect.any(String) };
}

const sixLive: Shell[] = Array<Shell>(6).fill("live");

// Shoots and waits until the other player has the state too, so neither player's next
// `next("game:state_update")` can pick up this shot's broadcast late
async function play(shooter: TestPlayer, other: TestPlayer, matchId: string, target: ShotTarget) {
  const [state] = await Promise.all([
    shoot(shooter, matchId, target),
    other.next<GameState>("game:state_update"),
  ]);
  return state;
}

// Five live shots at the opponent, alternating from `first`, who wins the round.
// Resolves with the round-ending state.
async function winRound(first: TestPlayer, second: TestPlayer, matchId: string) {
  for (const [shooter, other] of [[first, second], [second, first], [first, second], [second, first]]) {
    await play(shooter, other, matchId, "opponent");
  }
  return play(first, second, matchId, "opponent");
}

// The next round, once both players have it
async function nextRound(a: TestPlayer, b: TestPlayer) {
  const [state] = await Promise.all([
    a.next<GameState>("game:state_update"),
    b.next<GameState>("game:state_update"),
  ]);
  return state;
}

// The match's room is closed: its id is free again, and both players may sit down again
async function expectRoomClosed(a: TestPlayer, b: TestPlayer, roomId = "room-1") {
  await expect(refused(await connect(), "lobby:join_room", roomId)).resolves.toEqual({
    message: "Room does not exist",
  });
  await createRoom(a, roomId);
  await expect(joinRoom(b, roomId)).resolves.toMatchObject({ roomId });
}

// Two players in roomId, with the match started; resolves once both have the first state
async function startMatch(roomId = "room-1") {
  const a = await connect();
  const b = await connect();
  const { playerId: aId } = await createRoom(a, roomId);
  const aState = a.next<GameState>("game:state_update");
  const bState = b.next<GameState>("game:state_update");
  const joined = await joinRoom(b, roomId);
  const [stateForA, stateForB] = await Promise.all([aState, bState]);
  return { a, b, aId, bId: joined.players[1], stateForA, stateForB };
}

beforeEach(async () => {
  await startApp();
});

afterEach(async () => {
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
  it("starts when the second player joins: room_updated, then game:state_update to both", async () => {
    const { a, b, stateForA, stateForB } = await startMatch();

    expect(stateForA).toEqual(stateForB);
    expect(a.eventsSince(0)).toEqual([
      "lobby:room_created",
      "lobby:room_updated",
      "lobby:room_updated",
      "game:state_update",
    ]);
    expect(b.eventsSince(0)).toEqual(["lobby:room_updated", "game:state_update"]);
  });

  it("sends a valid public GameState for the two seated players", async () => {
    const { aId, bId, stateForA: state } = await startMatch();

    expect(gameStateSchema.safeParse(state).success).toBe(true);
    expect(state.matchId).toMatch(UUID);
    expect(state.players.map((p) => p.userId)).toEqual([aId, bId]);
    expect(state.players[0].hp).toBeGreaterThan(0);
    expect(state.players[1].hp).toBe(state.players[0].hp);
    expect(state.totalShells).toBe(state.liveCount + state.blankCount);
    expect(state.liveCount).toBeGreaterThan(0);
    expect(state.currentTurnUserId).toBe(aId);
    expect(state.lastAction).toBeNull();
    expect(state.roundWinnerUserId).toBeNull();
    // Best of 3, first round, nobody has won anything yet
    expect(state.round).toBe(1);
    expect(state.roundsToWin).toBe(2);
    expect(state.players.map((p) => p.roundWins)).toEqual([0, 0]);
    expect(state.matchWinnerUserId).toBeNull();
    // The match starts with freshly dealt shells, so the HUD announces the counts
    expect(state.newLoadout).toBe(true);
  });

  it("sends nothing but the public fields", async () => {
    const { stateForA } = await startMatch();

    expect(Object.keys(stateForA).sort()).toEqual(
      Object.keys(gameStateSchema.shape).sort(),
    );
  });

  it("strips whatever the engine keeps beyond the contract, like the hidden shell order", async () => {
    const stub = new StubMatchEngine();
    await restartApp({
      createMatch: (ids) => {
        const match = stub.createMatch(ids);
        return Object.assign(match, {
          state: { ...match.state, magazine: ["live", "blank", "live", "blank"] },
        });
      },
    });

    const { stateForA, stateForB } = await startMatch();

    expect(stateForA).not.toHaveProperty("magazine");
    expect(stateForB).not.toHaveProperty("magazine");
    expect(gameStateSchema.safeParse(stateForA).success).toBe(true);
  });

  it("gives every match its own id and keeps each room's events in that room", async () => {
    const first = await startMatch("room-1");
    const firstMarks = [first.a.received.length, first.b.received.length];

    const second = await startMatch("room-2");

    expect(second.stateForA.matchId).not.toBe(first.stateForA.matchId);
    await settle();
    expect(first.a.eventsSince(firstMarks[0])).toEqual([]);
    expect(first.b.eventsSince(firstMarks[1])).toEqual([]);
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
    const { a, b, aId, stateForA } = await startMatch();
    const mark = a.received.length;

    const ended = a.next<GameMatchEndedPayload>("game:match_ended");
    b.disconnect();

    const payload = await ended;
    expect(gameMatchEndedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({
      matchId: stateForA.matchId,
      winnerUserId: aId,
      reason: "forfeit",
    });
    await settle();
    // No room_updated for a room that is closed
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected", "game:match_ended"]);
  });

  it("mid-match: the creator leaving makes the joiner the winner", async () => {
    const { a, b, bId } = await startMatch();

    const ended = b.next<GameMatchEndedPayload>("game:match_ended");
    a.disconnect();

    await expect(ended).resolves.toMatchObject({ winnerUserId: bId, reason: "forfeit" });
  });

  it("mid-match: closes the room, so the winner is unseated and the room id is free", async () => {
    const { a, b } = await startMatch();
    const ended = a.next("game:match_ended");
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
    const ended = a.next("game:match_ended");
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

    const left = await a.send<LobbyRoomPayload>("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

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
    const { a, b, aId, stateForA } = await startMatch();
    await settle();
    const marks = [a.received.length, b.received.length];

    const ended = a.next<GameMatchEndedPayload>("game:match_ended");
    await b.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    await expect(ended).resolves.toEqual({
      matchId: stateForA.matchId,
      winnerUserId: aId,
      reason: "forfeit",
    });
    await settle();
    expect(a.eventsSince(marks[0])).toEqual(["game:match_ended"]);
    expect(b.eventsSince(marks[1])).toEqual(["lobby:room_left"]);
  });

  it("mid-match: closes the room, so both players may sit down again", async () => {
    const { a, b } = await startMatch();
    const ended = a.next("game:match_ended");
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

  it("mid-match: a tab opened after the seat was taken takes it over at once when the seat's socket drops", async () => {
    const { a, b, aId, stateForA } = await startMatch();
    const lateTab = await connect(aId);
    await settle(20);
    const markB = b.received.length;

    const resumed = b.next<GamePlayerReconnectedPayload>("game:player_reconnected");
    a.disconnect();

    await expect(resumed).resolves.toEqual({ matchId: stateForA.matchId, userId: aId });
    for (let waited = 0; lateTab.received.length < 2 && waited < 1000; waited += 10) {
      await settle(10);
    }
    expect(lateTab.received).toEqual([
      { event: "game:state_update", payload: stateForA },
      { event: "game:player_reconnected", payload: { matchId: stateForA.matchId, userId: aId } },
    ]);
    // No pause: the room never heard of a disconnect, and the new tab plays on
    expect(b.eventsSince(markB)).toEqual(["game:player_reconnected"]);
    await expect(shoot(lateTab, stateForA.matchId, "opponent")).resolves.toMatchObject({
      lastAction: { shooterUserId: aId },
    });
    await settle(TEST_RECONNECT_GRACE_MS * 2);
    expect(b.eventsSince(0)).not.toContain("game:match_ended");
  });

  it("mid-match: a tab open since before the seat was taken does not take it over", async () => {
    const userId = randomUUID();
    const earlyTab = await connect(userId);
    const a = await connect(userId);
    const b = await connect();
    await createRoom(a, "room-1");
    const started = b.next("game:state_update");
    await joinRoom(b, "room-1");
    await started;
    const mark = earlyTab.received.length;

    const paused = b.next<GamePlayerDisconnectedPayload>("game:player_disconnected");
    const ended = b.next<GameMatchEndedPayload>("game:match_ended");
    a.disconnect();

    await expect(paused).resolves.toMatchObject({ userId });
    await expect(ended).resolves.toMatchObject({ reason: "forfeit" });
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
    const marks = others.map((p) => p.received.length);

    await expect(shotRefused(player, payload)).resolves.toEqual(gameError(code));

    await settle();
    others.forEach((p, i) => expect(p.eventsSince(marks[i])).toEqual([]));
  }

  it("sends the resolved state to both players", async () => {
    await restartApp(scripted([live, blank, blank]));
    const { a, b, aId, bId, stateForA } = await startMatch();

    const forB = b.next<GameState>("game:state_update");
    const forA = await shoot(a, stateForA.matchId, "opponent");

    await expect(forB).resolves.toEqual(forA);
    expect(forA.players.map((p) => p.hp)).toEqual([3, 2]);
    expect(forA.currentTurnUserId).toBe(bId);
    expect(forA.lastAction).toEqual({ shooterUserId: aId, target: "opponent", shell: "live" });
    expect(forA).toMatchObject({ totalShells: 2, liveCount: 0, blankCount: 2, newLoadout: false });
    expect(Object.keys(forA).sort()).toEqual(Object.keys(gameStateSchema.shape).sort());
  });

  it("a blank at yourself keeps the turn", async () => {
    await restartApp(scripted([blank, live]));
    const { a, aId, stateForA } = await startMatch();

    const state = await shoot(a, stateForA.matchId, "self");

    expect(state.currentTurnUserId).toBe(aId);
    expect(state.players.map((p) => p.hp)).toEqual([3, 3]);
  });

  it("a blank at the opponent passes the turn", async () => {
    await restartApp(scripted([blank, live]));
    const { a, bId, stateForA } = await startMatch();

    const state = await shoot(a, stateForA.matchId, "opponent");

    expect(state.currentTurnUserId).toBe(bId);
  });

  it("strips whatever the engine returns beyond the contract", async () => {
    const { engine, matches } = recording(scripted([live, blank]));
    await restartApp(engine);
    const { a, b, stateForA } = await startMatch();
    const [match] = matches;
    const realShoot = match.shoot.bind(match);
    vi.spyOn(match, "shoot").mockImplementation(
      (shooterId, target) => ({ ...realShoot(shooterId, target), magazine: ["blank"] }) as GameState,
    );

    const forB = b.next<GameState>("game:state_update");
    const forA = await shoot(a, stateForA.matchId, "opponent");

    expect(forA).not.toHaveProperty("magazine");
    await expect(forB).resolves.not.toHaveProperty("magazine");
  });

  describe("refuses", () => {
    it("a shot out of turn, and the rightful shot still gets the first shell", async () => {
      await restartApp(scripted([live, blank]));
      const { a, b, stateForA } = await startMatch();

      await expectRefused(b, { matchId: stateForA.matchId, target: "opponent" }, "NOT_YOUR_TURN", [a]);

      const state = await shoot(a, stateForA.matchId, "opponent");
      expect(state.lastAction?.shell).toBe("live");
    });

    it("an unknown match", async () => {
      const { a, b } = await startMatch();

      await expectRefused(a, { matchId: randomUUID(), target: "self" }, "ACTOR_NOT_IN_MATCH", [b]);
    });

    it("a player outside the room, even with the real match id", async () => {
      const { a, b, stateForA } = await startMatch();
      const outsider = await connect();

      await expectRefused(
        outsider,
        { matchId: stateForA.matchId, target: "opponent" },
        "ACTOR_NOT_IN_MATCH",
        [a, b],
      );
    });

    it("another tab of the player whose turn it is", async () => {
      await restartApp(scripted([live, blank]));
      const { a, b, aId, stateForA } = await startMatch();
      const idleTab = await connect(aId);

      await expectRefused(
        idleTab,
        { matchId: stateForA.matchId, target: "opponent" },
        "ACTOR_NOT_IN_MATCH",
        [a, b],
      );

      const state = await shoot(a, stateForA.matchId, "opponent");
      expect(state.lastAction?.shell).toBe("live");
    });

    it("a player seated in another match", async () => {
      const first = await startMatch("room-1");
      const second = await startMatch("room-2");

      await expectRefused(
        second.a,
        { matchId: first.stateForA.matchId, target: "opponent" },
        "ACTOR_NOT_IN_MATCH",
        [first.a, first.b, second.b],
      );
    });
  });

  it.each([
    ["no payload", undefined],
    ["no matchId", { target: "self" }],
    ["a matchId that isn't a uuid", { matchId: "room-1", target: "self" }],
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
    await restartApp(scripted(sixLive));
    const { a, b, aId, bId, stateForA } = await startMatch();
    const { matchId } = stateForA;

    const roundOne = await winRound(a, b, matchId);
    expect(roundOne).toMatchObject({ roundWinnerUserId: aId, matchWinnerUserId: null });

    // The loser of each round shoots first in the next
    const roundTwo = await nextRound(a, b);
    expect(roundTwo).toMatchObject({
      round: 2,
      currentTurnUserId: bId,
      roundWinnerUserId: null,
      newLoadout: true,
    });
    expect(roundTwo.players.map((p) => p.hp)).toEqual([3, 3]);
    const roundTwoEnd = await winRound(b, a, matchId);
    expect(roundTwoEnd).toMatchObject({ roundWinnerUserId: bId, matchWinnerUserId: null });
    expect(roundTwoEnd.players.map((p) => p.roundWins)).toEqual([1, 1]);

    const roundThree = await nextRound(a, b);
    expect(roundThree).toMatchObject({ round: 3, currentTurnUserId: aId });
    const endedForA = a.next<GameMatchEndedPayload>("game:match_ended");
    const endedForB = b.next<GameMatchEndedPayload>("game:match_ended");
    const last = await winRound(a, b, matchId);

    expect(last.matchWinnerUserId).toBe(aId);
    expect(last.players.map((p) => p.roundWins)).toEqual([2, 1]);
    const expected = { matchId, winnerUserId: aId, reason: "completed" };
    await expect(endedForA).resolves.toEqual(expected);
    await expect(endedForB).resolves.toEqual(expected);
    expect(gameMatchEndedSchema.safeParse(await endedForA).success).toBe(true);
    await settle();
    // The deciding shot's state still arrives, then the end
    expect(a.received.slice(-2).map((r) => r.event)).toEqual(["game:state_update", "game:match_ended"]);

    // A shot after the end finds no match: the room closed with it
    await expect(shotRefused(a, { matchId, target: "self" })).resolves.toEqual(
      gameError("ACTOR_NOT_IN_MATCH"),
    );
    await expectRoomClosed(a, b);
  });

  it("waits for the round break before starting the next round", async () => {
    await restartApp(scripted(sixLive));
    const { a, b, stateForA } = await startMatch();
    await winRound(a, b, stateForA.matchId);
    const mark = a.received.length;

    await settle(TEST_ROUND_BREAK_MS / 5);
    expect(a.eventsSince(mark)).toEqual([]);

    await expect(a.next<GameState>("game:state_update")).resolves.toMatchObject({ round: 2 });
  });

  it("refuses a shot during the round break, and the next round still starts", async () => {
    await restartApp(scripted(sixLive));
    const { a, b, stateForA } = await startMatch();
    await winRound(a, b, stateForA.matchId);
    const markB = b.received.length;

    const nextForB = b.next<GameState>("game:state_update");
    await expect(
      shotRefused(a, { matchId: stateForA.matchId, target: "self" }),
    ).resolves.toEqual(gameError("ROUND_ENDED"));

    await expect(nextForB).resolves.toMatchObject({ round: 2 });
    expect(b.eventsSince(markB)).toEqual(["game:state_update"]);
  });

  it("an engine bug when starting the next round closes the room instead of crashing", async () => {
    const { engine, matches } = recording(scripted(sixLive));
    await restartApp(engine);
    const { a, b, stateForA } = await startMatch();
    vi.spyOn(matches[0], "startNextRound").mockImplementation(() => {
      throw new Error("engine bug");
    });
    await winRound(a, b, stateForA.matchId);

    const aborted = gameError("MATCH_ABORTED");
    await expect(
      Promise.all([a.next<GameErrorPayload>("game:error"), b.next<GameErrorPayload>("game:error")]),
    ).resolves.toEqual([aborted, aborted]);
    await expectRoomClosed(a, b);
  });

  it.each([
    [
      "leaves the room",
      (player: TestPlayer) =>
        void player.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left"),
    ],
  ])(
    "a player who %s during the round break forfeits once, and the next round never starts",
    async (_case, leave) => {
      const { engine, matches } = recording(scripted(sixLive));
      await restartApp(engine);
      const { a, b, aId, stateForA } = await startMatch();
      const startNextRound = vi.spyOn(matches[0], "startNextRound");
      await winRound(a, b, stateForA.matchId);
      const mark = a.received.length;

      const ended = a.next<GameMatchEndedPayload>("game:match_ended");
      leave(b);

      await expect(ended).resolves.toEqual({
        matchId: stateForA.matchId,
        winnerUserId: aId,
        reason: "forfeit",
      });
      await settle(TEST_ROUND_BREAK_MS * 3);
      expect(a.eventsSince(mark)).toEqual(["game:match_ended"]);
      expect(startNextRound).not.toHaveBeenCalled();
    },
  );
});

describe("reconnect grace period", () => {
  function disconnected(player: TestPlayer) {
    return player.next<GamePlayerDisconnectedPayload>("game:player_disconnected");
  }

  // Connects a new socket for userId and resolves once `stayer` heard the reconnect and the
  // new socket has its own two events (the state, then player_reconnected): they arrive on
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
    const { a, b, bId, stateForA } = await startMatch();
    const mark = a.received.length;

    const paused = disconnected(a);
    b.disconnect();

    const payload = await paused;
    expect(gamePlayerDisconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toMatchObject({ matchId: stateForA.matchId, userId: bId });
    const left = Date.parse(payload.deadline) - Date.now();
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThanOrEqual(TEST_RECONNECT_GRACE_MS);
    await settle(TEST_RECONNECT_GRACE_MS / 3);
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected"]);
  });

  it("refuses shots while paused", async () => {
    const { a, b, stateForA } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    await expect(shotRefused(a, { matchId: stateForA.matchId, target: "self" })).resolves.toEqual(
      gameError("MATCH_PAUSED"),
    );
  });

  it("forfeits once the deadline passes", async () => {
    const { a, b, aId, stateForA } = await startMatch();
    const mark = a.received.length;

    const ended = a.next<GameMatchEndedPayload>("game:match_ended");
    b.disconnect();

    await expect(ended).resolves.toEqual({
      matchId: stateForA.matchId,
      winnerUserId: aId,
      reason: "forfeit",
    });
    expect(a.eventsSince(mark)).toEqual(["game:player_disconnected", "game:match_ended"]);
  });

  it("a new socket of the same user takes the seat back and resumes with the same state", async () => {
    await restartApp(scripted(["live", "blank", "blank", "blank"]));
    const { a, b, bId, stateForA } = await startMatch();
    const { matchId } = stateForA;
    const [, lastState] = await Promise.all([
      shoot(a, matchId, "opponent"),
      b.next<GameState>("game:state_update"),
    ]);
    const paused = disconnected(a);
    b.disconnect();
    await paused;

    const { player: b2, payload } = await reconnect(a, bId);

    expect(gamePlayerReconnectedSchema.safeParse(payload).success).toBe(true);
    expect(payload).toEqual({ matchId, userId: bId });
    // The returning socket first gets the state, then hears the room's news like everyone else
    expect(b2.received).toEqual([
      { event: "game:state_update", payload: lastState },
      { event: "game:player_reconnected", payload },
    ]);

    // The match goes on: it is b's turn
    const forA = a.next<GameState>("game:state_update");
    const state = await shoot(b2, matchId, "opponent");
    await expect(forA).resolves.toEqual(state);
    await settle(TEST_RECONNECT_GRACE_MS * 2);
    expect(a.eventsSince(0)).not.toContain("game:match_ended");
  });

  it("the returning socket owns the seat", async () => {
    const { a, b, aId, bId, stateForA } = await startMatch();
    const paused = disconnected(a);
    b.disconnect();
    await paused;
    const reconnected = a.next("game:player_reconnected");
    const b2 = await connect(bId);
    await reconnected;

    const ended = a.next<GameMatchEndedPayload>("game:match_ended");
    await b2.send("lobby:leave_room", { roomId: "room-1" }, "lobby:room_left");

    await expect(ended).resolves.toEqual({
      matchId: stateForA.matchId,
      winnerUserId: aId,
      reason: "forfeit",
    });
  });

  it("a socket connecting after the deadline gets nothing from the old match", async () => {
    const { a, b, bId } = await startMatch();
    const ended = a.next("game:match_ended");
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

  it("a disconnect during the round break: the next round still starts, shots wait, the deadline forfeits", async () => {
    await restartApp(scripted(sixLive));
    const { a, b, aId, bId, stateForA } = await startMatch();
    await winRound(a, b, stateForA.matchId);

    const paused = disconnected(a);
    const roundTwo = a.next<GameState>("game:state_update");
    b.disconnect();
    await paused;

    // The loser of round 1 is still the one to start round 2
    await expect(roundTwo).resolves.toMatchObject({ round: 2, currentTurnUserId: bId });
    await expect(shotRefused(a, { matchId: stateForA.matchId, target: "self" })).resolves.toEqual(
      gameError("MATCH_PAUSED"),
    );
    await expect(a.next<GameMatchEndedPayload>("game:match_ended")).resolves.toMatchObject({
      winnerUserId: aId,
      reason: "forfeit",
    });
  });

  it("a reconnect after the round break resumes round 2 with the loser to shoot", async () => {
    await restartApp(scripted(sixLive));
    const { a, b, bId, stateForA } = await startMatch();
    await winRound(a, b, stateForA.matchId);
    const paused = disconnected(a);
    const roundTwo = a.next<GameState>("game:state_update");
    b.disconnect();
    await paused;
    const state = await roundTwo;

    const { player: b2 } = await reconnect(a, bId);

    expect(b2.received[0]).toEqual({ event: "game:state_update", payload: state });
    await expect(shoot(b2, stateForA.matchId, "opponent")).resolves.toMatchObject({
      round: 2,
      lastAction: { shooterUserId: bId },
    });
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
    const { a, b, aId, stateForA } = await startMatch();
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
      "game:state_update",
      "game:player_disconnected",
      "game:player_reconnected",
    ]);
    // The same deadline the room heard when b dropped, so a countdown stays honest
    expect(a2.received[1].payload).toEqual(bPayload);
    await expect(shotRefused(a2, { matchId: stateForA.matchId, target: "self" })).resolves.toEqual(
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
    // The first drop's deadline passes without a forfeit
    await settle(TEST_RECONNECT_GRACE_MS * 0.8);
    expect(a.eventsSince(mark)).toEqual([]);
    await expect(a.next<GameMatchEndedPayload>("game:match_ended")).resolves.toMatchObject({
      reason: "forfeit",
    });
  });
});
