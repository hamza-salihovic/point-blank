import type { INestApplication } from "@nestjs/common";
import {
  chatConversationSchema,
  friendDataSchema,
  publicUserSchema,
  userPresenceSchema,
  type GameUpdatesPayload,
  type LobbyRoomPayload,
  type UserPresence,
} from "@pointblank/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FriendshipStatus } from "../src/generated/prisma/enums";
import { PRESENCE_OFFLINE_GRACE_MS } from "../src/presence/presence.tokens";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { e2eHarness, type User } from "./e2e-helpers";
import { listen, settle, TestPlayer } from "./socket-client";

const ONLINE = { status: "ONLINE", lastOnline: null } as const;
const OFFLINE = { status: "OFFLINE", lastOnline: null } as const;

function presenceUpdates(client: TestPlayer, since = 0): UserPresence[] {
  return client.received
    .slice(since)
    .filter((entry) => entry.event === "presence:update")
    .map((entry) => userPresenceSchema.parse(entry.payload));
}

// Call before the action that triggers the update: only later events count
function waitForPresence(
  client: TestPlayer,
  userId: string,
  status: UserPresence["status"],
  since = client.received.length,
): Promise<UserPresence> {
  return client.waitFor(
    () => presenceUpdates(client, since).find((u) => u.userId === userId && u.status === status),
    `presence:update ${userId} -> ${status}`,
  );
}

describe("Presence (offline grace = 0)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let url: string;
  const { user: createUser, tab: connect, disconnectAll, http, block } = e2eHarness(() => ({
    app,
    url,
  }));

  async function makeFriends(a: User, b: User): Promise<void> {
    await prisma.friendship.create({
      data: { requesterId: a.id, targetId: b.id, status: FriendshipStatus.ACCEPTED },
    });
  }

  function get(path: string, viewer: User) {
    return http().get(path).set("Cookie", viewer.cookie).expect(200);
  }

  async function profilePresence(viewer: User, handle: string) {
    const res = await get(`/api/users/${handle}`, viewer);
    return publicUserSchema.parse(res.body).presence;
  }

  async function chatPartnerPresence(viewer: User) {
    const res = await get("/api/chat", viewer);
    return chatConversationSchema.array().parse(res.body)[0].partner.presence;
  }

  beforeAll(async () => {
    app = await createTestApp((builder) =>
      builder.overrideProvider(PRESENCE_OFFLINE_GRACE_MS).useValue(0),
    );
    prisma = app.get(PrismaService);
    url = await listen(app);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetDatabase(app);
  });

  afterEach(async () => {
    disconnectAll();
    await settle(50);
  });

  it("stays ONLINE across tabs and persists lastOnline when the final tab disconnects", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const carol = await createUser("carol"); // stranger
    await makeFriends(alice, bob);

    const bobTab = await connect(bob);
    const carolTab = await connect(carol);
    await settle(50);
    expect(bobTab.received).toEqual([]);
    expect(carolTab.received).toEqual([]);

    const aliceOnline = waitForPresence(bobTab, alice.id, "ONLINE");
    const aliceTab1 = await connect(alice);
    expect(await aliceOnline).toEqual({ userId: alice.id, ...ONLINE });

    // A second tab, then closing the first one, broadcasts nothing
    const mark = bobTab.received.length;
    const aliceTab2 = await connect(alice);
    aliceTab1.disconnect();
    await settle(100);
    expect(presenceUpdates(bobTab, mark)).toEqual([]);

    const aliceOffline = waitForPresence(bobTab, alice.id, "OFFLINE");
    aliceTab2.disconnect();
    const { lastOnline } = await aliceOffline;
    expect(lastOnline).not.toBeNull();
    const row = await prisma.user.findUnique({ select: { lastOnline: true }, where: { id: alice.id } });
    expect(row?.lastOnline?.toISOString()).toBe(lastOnline);
    expect(carolTab.received).toEqual([]);
  });

  it("moves to IN_GAME when a 1v1 match starts (not in the lobby) and back to ONLINE on forfeit", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const observer = await createUser("observer");
    await makeFriends(alice, observer);
    await makeFriends(bob, observer);

    const obsTab = await connect(observer);
    const nextForBoth = (status: UserPresence["status"]) =>
      Promise.all([alice.id, bob.id].map((id) => waitForPresence(obsTab, id, status)));
    const bothConnected = nextForBoth("ONLINE");
    const aliceTab = await connect(alice);
    const bobTab = await connect(bob);
    await bothConnected;

    const beforeLobby = obsTab.received.length;
    await aliceTab.send<LobbyRoomPayload>("lobby:create_room", { roomId: "room-1" }, "lobby:room_created");
    await settle(100);
    expect(presenceUpdates(obsTab, beforeLobby)).toEqual([]);

    const bothInGame = nextForBoth("IN_GAME");
    const matchStart = aliceTab.next<GameUpdatesPayload>("game:updates");
    bobTab.emit("lobby:join_room", { roomId: "room-1" });
    await Promise.all([matchStart, bothInGame]);

    // Both return to ONLINE, the leaver included
    const bothBack = nextForBoth("ONLINE");
    aliceTab.emit("lobby:leave_room", { roomId: "room-1" });
    await bothBack;
  });

  it("keeps concurrent matches apart and an away player IN_GAME until the match ends", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const carol = await createUser("carol");
    const observer = await createUser("observer");
    for (const player of [alice, bob, carol]) {
      await makeFriends(player, observer);
    }
    const obsTab = await connect(observer);
    const aliceTab = await connect(alice);
    const bobTab = await connect(bob);
    const carolTab = await connect(carol);

    // Alice plays Bob while Carol plays a bot
    const allInGame = Promise.all(
      [alice, bob, carol].map(({ id }) => waitForPresence(obsTab, id, "IN_GAME")),
    );
    await aliceTab.send("lobby:create_room", { roomId: "room-1" }, "lobby:room_created");
    bobTab.emit("lobby:join_room", { roomId: "room-1" });
    const { roomId } = await carolTab.send<LobbyRoomPayload>(
      "lobby:play_bot",
      { difficulty: "easy" },
      "lobby:room_created",
    );
    await allInGame;

    // Alice drops, and Carol's match ends: only Carol's status changes
    const mark = obsTab.received.length;
    const aliceAway = bobTab.next("game:player_disconnected");
    aliceTab.disconnect();
    await aliceAway;
    const carolBack = waitForPresence(obsTab, carol.id, "ONLINE");
    carolTab.emit("lobby:leave_room", { roomId });
    await carolBack;
    await settle(50);
    expect(presenceUpdates(obsTab, mark)).toEqual([{ userId: carol.id, ...ONLINE }]);

    // Bob leaves and is back ONLINE; Alice has no socket left and goes OFFLINE
    const bobBack = waitForPresence(obsTab, bob.id, "ONLINE");
    const aliceOffline = waitForPresence(obsTab, alice.id, "OFFLINE");
    bobTab.emit("lobby:leave_room", { roomId: "room-1" });
    await bobBack;
    expect((await aliceOffline).lastOnline).not.toBeNull();
  });

  it("exposes presence to everyone on users, friends and chat, while masking blocked users", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob"); // accepted friend
    const carol = await createUser("carol"); // stranger
    const dave = await createUser("dave"); // blocked by Alice
    await makeFriends(alice, bob);
    await block(alice, dave);
    await prisma.chatMessage.createMany({
      data: [
        { senderId: alice.id, recipientId: bob.id, content: "hi friend" },
        { senderId: alice.id, recipientId: carol.id, content: "hi stranger" },
        { senderId: alice.id, recipientId: dave.id, content: "before block" },
      ],
    });

    const bobTab = await connect(bob);
    const aliceOnline = waitForPresence(bobTab, alice.id, "ONLINE");
    await connect(alice);
    await aliceOnline;
    // Dave is online too, so masking him for Alice is checked, not his real OFFLINE
    await connect(dave);
    await settle(100);

    // Self, accepted friends, and strangers all see live presence; blocked users see masked OFFLINE
    expect(await profilePresence(alice, alice.id)).toEqual(ONLINE);
    expect(await profilePresence(bob, alice.id)).toEqual(ONLINE);
    expect(await profilePresence(carol, alice.id)).toEqual(ONLINE);
    expect(await profilePresence(dave, alice.id)).toEqual(OFFLINE);
    expect(await profilePresence(alice, dave.id)).toEqual(OFFLINE);

    expect(await profilePresence(carol, alice.username)).toEqual(ONLINE);
    expect(await profilePresence(dave, alice.username)).toEqual(OFFLINE);
    expect(await profilePresence(alice, dave.username)).toEqual(OFFLINE);

    const bobFriends = friendDataSchema.parse((await get("/api/friends", bob)).body);
    expect(bobFriends.friends.map((friend) => friend.presence)).toEqual([ONLINE]);
    const aliceFriends = friendDataSchema.parse((await get("/api/friends", alice)).body);
    expect(aliceFriends.blocked.map((blocked) => blocked.presence)).toEqual([OFFLINE]);

    expect(await chatPartnerPresence(bob)).toEqual(ONLINE);
    expect(await chatPartnerPresence(carol)).toEqual(ONLINE);
    expect(await chatPartnerPresence(dave)).toEqual(OFFLINE);
  });

  it("syncs presence through friend accept, auto-accept, unfriend and block", async () => {
    const alice = await createUser("alice");
    const bob = await createUser("bob");
    const carol = await createUser("carol");
    const aliceTab = await connect(alice);
    const bobTab = await connect(bob);
    const carolTab = await connect(carol);
    await settle(50);

    const post = (path: string, user: User) =>
      http().post(`/api/friends/${path}`).set("Cookie", user.cookie).expect(201);
    // Alice's and Bob's next update about each other
    const nextForBoth = (status: UserPresence["status"]) =>
      Promise.all([waitForPresence(aliceTab, bob.id, status), waitForPresence(bobTab, alice.id, status)]);
    const bothMasked = [bob.id, alice.id].map((userId) => ({ userId, ...OFFLINE }));

    // Neither blocking a stranger nor a pending request emits anything
    await post(`${carol.id}/block`, alice);
    await post(bob.id, alice);
    await settle(80);
    for (const tab of [aliceTab, bobTab, carolTab]) {
      expect(presenceUpdates(tab)).toEqual([]);
    }

    const accepted = nextForBoth("ONLINE");
    await post(`${alice.id}/accept`, bob);
    await accepted;

    const unfriended = nextForBoth("OFFLINE");
    await http().delete(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(200);
    expect(await unfriended).toEqual(bothMasked);

    // A request in the reverse direction auto-accepts
    await post(bob.id, alice);
    const autoAccepted = nextForBoth("ONLINE");
    await post(alice.id, bob);
    await autoAccepted;

    const blocked = nextForBoth("OFFLINE");
    await post(`${bob.id}/block`, alice);
    expect(await blocked).toEqual(bothMasked);
  });

  it("stamps lastOnline for connected users on graceful app shutdown", async () => {
    const shutdownApp = await createTestApp((builder) =>
      builder.overrideProvider(PRESENCE_OFFLINE_GRACE_MS).useValue(0),
    );
    const shutdownUrl = await listen(shutdownApp);
    const alice = await createUser("alice");
    const oldStamp = new Date("2020-01-01T00:00:00.000Z");

    const aliceTab = await TestPlayer.connect(shutdownUrl, alice.cookie);
    await settle(50);
    await prisma.user.update({ where: { id: alice.id }, data: { lastOnline: oldStamp } });

    await shutdownApp.close();
    aliceTab.disconnect();

    const row = await prisma.user.findUnique({ select: { lastOnline: true }, where: { id: alice.id } });
    expect(row?.lastOnline).toBeInstanceOf(Date);
    expect(row?.lastOnline?.getTime()).toBeGreaterThan(oldStamp.getTime());
  });
});
