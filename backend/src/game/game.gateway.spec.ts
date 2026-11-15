import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Test } from "@nestjs/testing";
import {
  gameMatchEndedSchema,
  gameStateSchema,
  type GameMatchEndedPayload,
  type GameState,
  type LobbyErrorPayload,
  type LobbyRoomPayload,
  type LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { GameModule } from "./game.module";
import { MATCH_ENGINE, type MatchEngine } from "./match-engine";
import { StubMatchEngine } from "./stub-match-engine";

// Real Socket.IO server and clients: a fresh GameModule app per test, so rooms never leak between tests
let app: INestApplication;
let url: string;
const players: TestPlayer[] = [];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function startApp(engine?: MatchEngine): Promise<void> {
  let builder = Test.createTestingModule({ imports: [GameModule] });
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
  });

  it("sends nothing but the public fields", async () => {
    const { stateForA } = await startMatch();

    expect(Object.keys(stateForA).sort()).toEqual(
      Object.keys(gameStateSchema.shape).sort(),
    );
  });

  it("strips whatever the engine keeps beyond the contract, like the hidden shell order", async () => {
    await app.close();
    const stub = new StubMatchEngine();
    await startApp({
      createMatch: (ids) => ({
        ...stub.createMatch(ids),
        magazine: ["live", "blank", "live", "blank"],
      }) as GameState,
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

  it("mid-match: the player who stayed wins by forfeit", async () => {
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
    expect(a.eventsSince(mark)).toEqual(["game:match_ended"]);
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

  it("mid-match: closing the tab with the seat forfeits, even with another tab open", async () => {
    const { a, b, aId, bId } = await startMatch();
    await connect(aId);

    const ended = b.next<GameMatchEndedPayload>("game:match_ended");
    a.disconnect();

    await expect(ended).resolves.toMatchObject({ winnerUserId: bId, reason: "forfeit" });
  });
});
