import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import type {
  LobbyErrorPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
} from "@pointblank/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listen, settle, TestPlayer } from "../../test/socket-client";
import { GameModule } from "./game.module";

// Real Socket.IO server and clients: a fresh GameModule app per test, so rooms never leak between tests
let app: INestApplication;
let url: string;
const players: TestPlayer[] = [];

async function connect(): Promise<TestPlayer> {
  const player = await TestPlayer.connect(url);
  players.push(player);
  return player;
}

function createRoom(player: TestPlayer, roomId: string) {
  const created = player.next<LobbyRoomPayload>("lobby:room_created");
  const updated = player.next<LobbyRoomUpdatedPayload>("lobby:room_updated");
  player.emit("lobby:create_room", { roomId });
  return Promise.all([created, updated]);
}

function joinRoom(player: TestPlayer, roomId: string) {
  return player.send<LobbyRoomUpdatedPayload>("lobby:join_room", { roomId }, "lobby:room_updated");
}

function refused(player: TestPlayer, event: string, roomId: string) {
  return player.send<LobbyErrorPayload>(event, { roomId }, "lobby:error");
}

beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({
    imports: [GameModule],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  url = await listen(app);
});

afterEach(async () => {
  for (const player of players.splice(0)) {
    player.disconnect();
  }
  await app.close();
});

describe("lobby:create_room", () => {
  it("seats the creator and sends room_created then room_updated", async () => {
    const a = await connect();

    const [created, updated] = await createRoom(a, "room-1");

    expect(created).toEqual({ roomId: "room-1" });
    expect(updated).toEqual({ roomId: "room-1", players: [a.socketId] });
    expect(a.eventsSince(0)).toEqual(["lobby:room_created", "lobby:room_updated"]);
  });

  it("trims the room id", async () => {
    const a = await connect();
    const b = await connect();

    const [created] = await createRoom(a, "  room-1  ");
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
    // Socket.IO keeps every socket in a private room named after its id, and the
    // players list makes those ids public. A lobby room must not be able to reach it.
    const victim = await connect();
    const attacker = await connect();

    const [created, updated] = await createRoom(attacker, victim.socketId);
    expect(created).toEqual({ roomId: victim.socketId });
    expect(updated.players).toEqual([attacker.socketId]);

    await settle();
    expect(victim.eventsSince(0)).toEqual([]);
  });
});

describe("lobby:join_room", () => {
  it("seats the second player and sends the player list to both", async () => {
    const a = await connect();
    const b = await connect();
    await createRoom(a, "room-1");

    const aUpdate = a.next<LobbyRoomUpdatedPayload>("lobby:room_updated");
    const bUpdate = await joinRoom(b, "room-1");

    const expected = { roomId: "room-1", players: [a.socketId, b.socketId] };
    expect(bUpdate).toEqual(expected);
    await expect(aUpdate).resolves.toEqual(expected);
  });

  it("refuses a third player, and only the third player hears about it", async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    await createRoom(a, "room-1");
    await joinRoom(b, "room-1");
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
    await createRoom(b, "room-2");

    await expect(refused(a, "lobby:join_room", "room-2")).resolves.toEqual({
      message: "You are already in a room",
    });

    // room-2 still has a free seat, so a was not added to it
    await expect(joinRoom(c, "room-2")).resolves.toEqual({
      roomId: "room-2",
      players: [b.socketId, c.socketId],
    });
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
    for (const event of ["lobby:create_room", "lobby:join_room"]) {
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

    const [created] = await createRoom(a, "r".repeat(20));
    expect(created.roomId).toHaveLength(20);
  });
});

describe("disconnect", () => {
  it("frees the seat and sends the new player list to whoever is left", async () => {
    const a = await connect();
    const b = await connect();
    const c = await connect();
    await createRoom(a, "room-1");
    await joinRoom(b, "room-1");
    await settle();

    const update = a.next<LobbyRoomUpdatedPayload>("lobby:room_updated");
    b.disconnect();
    await expect(update).resolves.toEqual({ roomId: "room-1", players: [a.socketId] });

    // The seat can be taken again
    await expect(joinRoom(c, "room-1")).resolves.toEqual({
      roomId: "room-1",
      players: [a.socketId, c.socketId],
    });
  });

  it("deletes the room once its last player leaves", async () => {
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
});
