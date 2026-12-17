import { makeBotId, type UserId, type UserPresence } from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import type { Server } from "socket.io";
import { describe, expect, it } from "vitest";
import { userChannel } from "../auth/socket-user";
import type { FriendsService, FriendshipChangeListener } from "../friends/friends.service";
import { GameEventBus, type MatchInfo } from "../game/events";
import type { PrismaService } from "../prisma/prisma.service";
import { PresenceStore } from "./presence-store";
import { PresenceService } from "./presence.service";

const ALICE = "00000000-0000-4000-8000-000000000001";
const BOB = "00000000-0000-4000-8000-000000000002";
const CAROL = "00000000-0000-4000-8000-000000000003";
const BOT = makeBotId("hard");

type FakeUserRow = {
  id: UserId;
  lastOnline: Date | null;
};

type EmittedEvent = {
  rooms: string[];
  event: string;
  payload: UserPresence;
};

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function createHarness(offlineGraceMs = 0) {
  const users = new Map<UserId, FakeUserRow>();
  const acceptedPairs = new Set<string>();
  const emitted: EmittedEvent[] = [];
  let friendListener: FriendshipChangeListener | undefined;
  // One-shot gates / faults for async ordering tests.
  let gateFindUnique: Promise<void> | undefined;
  let gateAreFriends: Promise<void> | undefined;
  let gateFriendLookup: Promise<void> | undefined;
  let failNextFriendLookup = false;
  let failNextFriendCheck = false;
  let failNextStampWrite = false;

  const pairKey = (a: UserId, b: UserId) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const isFriend = (a: UserId, b: UserId) => a !== b && acceptedPairs.has(pairKey(a, b));

  const fakePrisma = {
    user: {
      findUnique: async ({ where }: { where: { id: UserId } }) => {
        const gate = gateFindUnique;
        gateFindUnique = undefined;
        await gate;
        const row = users.get(where.id);
        return row ? { ...row } : null;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: UserId | { in: UserId[] } };
        data: Partial<FakeUserRow>;
      }) => {
        if (failNextStampWrite) {
          failNextStampWrite = false;
          throw new Error("transient DB failure");
        }
        const ids = typeof where.id === "string" ? [where.id] : where.id.in;
        let count = 0;
        for (const id of ids) {
          const row = users.get(id);
          if (row) {
            Object.assign(row, data);
            count += 1;
          }
        }
        return { count };
      },
    },
  } as unknown as PrismaService;

  const fakeFriends = {
    areFriends: async (a: UserId, b: UserId) => {
      if (failNextFriendCheck) {
        failNextFriendCheck = false;
        throw new Error("transient DB failure");
      }
      const friends = isFriend(a, b);
      const gate = gateAreFriends;
      gateAreFriends = undefined;
      await gate;
      return friends;
    },
    getAcceptedFriendIds: async (userId: UserId) => {
      if (failNextFriendLookup) {
        failNextFriendLookup = false;
        throw new Error("transient DB failure");
      }
      // Like a slow query: the answer is from when the lookup started
      const friendIds = [...users.keys()].filter((id) => isFriend(userId, id));
      const gate = gateFriendLookup;
      gateFriendLookup = undefined;
      await gate;
      return friendIds;
    },
    onFriendshipChange: (listener: FriendshipChangeListener) => {
      friendListener = listener;
      return () => (friendListener = undefined);
    },
  } as unknown as FriendsService;

  const fakeServer = {
    to: (rooms: string | string[]) => ({
      emit: (event: string, payload: UserPresence) => {
        emitted.push({ rooms: [rooms].flat(), event, payload });
      },
    }),
  } as unknown as Server;

  const store = new PresenceStore(offlineGraceMs);
  const bus = new GameEventBus();
  const service = new PresenceService(store, fakePrisma, fakeFriends, bus);
  service.setServer(fakeServer);
  service.onModuleInit();

  return {
    service,
    store,
    users,
    emitted,
    addUser: (id: UserId, init: Partial<Omit<FakeUserRow, "id">> = {}) => {
      users.set(id, { id, lastOnline: null, ...init });
    },
    setAccepted: (a: UserId, b: UserId, accepted: boolean) => {
      if (accepted) {
        acceptedPairs.add(pairKey(a, b));
      } else {
        acceptedPairs.delete(pairKey(a, b));
      }
    },
    gateFindUnique: (gate: Promise<void>) => {
      gateFindUnique = gate;
    },
    gateAreFriends: (gate: Promise<void>) => {
      gateAreFriends = gate;
    },
    gateFriendLookup: (gate: Promise<void>) => {
      gateFriendLookup = gate;
    },
    failNextFriendLookup: () => {
      failNextFriendLookup = true;
    },
    failNextFriendCheck: () => {
      failNextFriendCheck = true;
    },
    failNextStampWrite: () => {
      failNextStampWrite = true;
    },
    startMatch: (...players: MatchInfo["players"]): MatchInfo => {
      const match = { matchId: randomUUID(), roomId: randomUUID(), players, startedAt: new Date() };
      bus.publish("matchStarted", { match, seed: null });
      return match;
    },
    endMatch: (match: MatchInfo) =>
      bus.publish("matchEnded", {
        match,
        result: { kind: "terminated", reason: "server_error" },
        endedAt: new Date(),
        durationMs: 0,
      }),
    emitFriendChange: (userA: UserId, userB: UserId) => friendListener?.(userA, userB),
  };
}

describe("PresenceService", () => {
  it("syncPair for a newly accepted friend never suppresses IN_GAME broadcasts to other friends", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.addUser(CAROL);
    h.setAccepted(ALICE, CAROL, true);

    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.emitted.length = 0;

    const gate = deferred();
    h.gateFindUnique(gate.promise);

    h.setAccepted(ALICE, BOB, true);
    h.emitFriendChange(ALICE, BOB);
    h.startMatch(ALICE, BOT);

    gate.resolve();
    await flushMicrotasks();

    const carolInGame = h.emitted.find(
      (e) =>
        e.rooms.includes(userChannel(CAROL)) &&
        e.payload.userId === ALICE &&
        e.payload.status === "IN_GAME",
    );
    expect(carolInGame).toBeDefined();
  });

  it("unfriending while a transition job is in flight sends the ex-friend only masked OFFLINE", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);

    const gate = deferred();
    h.gateFriendLookup(gate.promise);

    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.setAccepted(ALICE, BOB, false);
    h.emitFriendChange(ALICE, BOB);

    gate.resolve();
    await flushMicrotasks();

    const bobEventsForAlice = h.emitted.filter(
      (e) => e.rooms.includes(userChannel(BOB)) && e.payload.userId === ALICE,
    );
    expect(bobEventsForAlice.map((e) => e.payload)).toEqual([
      { userId: ALICE, status: "OFFLINE", lastOnline: null },
    ]);
  });

  it.each([
    ["user read", "gateFindUnique"],
    ["friendship check", "gateAreFriends"],
  ] as const)("unfriending during the %s of a pair sync never leaks live status", async (_, gateLookup) => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.emitted.length = 0;

    const gate = deferred();
    h[gateLookup](gate.promise);

    h.setAccepted(ALICE, BOB, true);
    h.emitFriendChange(ALICE, BOB);
    await flushMicrotasks();
    h.setAccepted(ALICE, BOB, false);
    h.emitFriendChange(ALICE, BOB);
    h.startMatch(ALICE, BOT);

    gate.resolve();
    await flushMicrotasks();

    const bobEventsForAlice = h.emitted.filter(
      (e) => e.rooms.includes(userChannel(BOB)) && e.payload.userId === ALICE,
    );
    expect(bobEventsForAlice.map((e) => e.payload)).toEqual([
      { userId: ALICE, status: "OFFLINE", lastOnline: null },
    ]);
  });

  it("tells a new friend that the match ended when it ends during the next friend lookup", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();

    // Alice's match starts while the sync for her new friend Bob is running, so he gets IN_GAME
    const userRead = deferred();
    h.gateFindUnique(userRead.promise);
    const friendLookup = deferred();
    h.gateFriendLookup(friendLookup.promise);
    h.setAccepted(ALICE, BOB, true);
    h.emitFriendChange(ALICE, BOB);
    await flushMicrotasks();
    const match = h.startMatch(ALICE, BOT);
    userRead.resolve();
    await flushMicrotasks();

    h.endMatch(match);
    friendLookup.resolve();
    await flushMicrotasks();

    const statuses = h.emitted
      .filter((e) => e.rooms.includes(userChannel(BOB)) && e.payload.userId === ALICE)
      .map((e) => e.payload.status);
    expect(statuses).toEqual(["IN_GAME", "ONLINE"]);
  });

  it("dedups broadcasts when rapid transitions collapse into the same status", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.emitted.length = 0;

    // Second tab, and a match that starts and ends before any sync runs, all resolve to ONLINE.
    h.service.handleConnection(ALICE, "a2");
    h.endMatch(h.startMatch(ALICE, BOT));
    await flushMicrotasks();
    expect(h.emitted).toEqual([]);
  });

  it("does not emit a stale lastOnline or drop the real OFFLINE broadcast when going offline mid-query", async () => {
    const oldLastOnline = new Date("2020-01-01T00:00:00.000Z");
    const h = createHarness();
    h.addUser(ALICE, { lastOnline: oldLastOnline });
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);

    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.emitted.length = 0;

    const gate = deferred();
    h.gateFriendLookup(gate.promise);

    // Start match (queues non-offline job), then drop socket and end match while DB lookup awaits.
    const match = h.startMatch(ALICE, BOT);
    h.service.handleDisconnect(ALICE, "a1");
    h.endMatch(match);

    gate.resolve();
    await flushMicrotasks();

    expect(h.emitted).toHaveLength(1);
    expect(h.emitted[0]?.payload.status).toBe("OFFLINE");
    expect(h.emitted[0]?.payload.lastOnline).not.toBeNull();
    expect(h.emitted[0]?.payload.lastOnline).not.toBe(oldLastOnline.toISOString());
    expect(h.emitted[0]?.payload.lastOnline).toBe(h.users.get(ALICE)?.lastOnline?.toISOString());
  });

  it("still broadcasts OFFLINE after a transient DB error on the initial ONLINE sync", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);

    h.failNextFriendLookup();
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    expect(h.emitted).toEqual([]);

    h.service.handleDisconnect(ALICE, "a1");
    await flushMicrotasks();

    expect(h.emitted).toHaveLength(1);
    expect(h.emitted[0]?.payload.status).toBe("OFFLINE");
    expect(h.emitted[0]?.payload.lastOnline).not.toBeNull();
  });

  it("moves only the human to IN_GAME in a bot match, per match even when both share a bot ID", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.addUser(CAROL);
    h.setAccepted(ALICE, CAROL, true);
    h.setAccepted(BOB, CAROL, true);
    h.service.handleConnection(ALICE, "a1");
    h.service.handleConnection(BOB, "b1");
    await flushMicrotasks();
    h.emitted.length = 0;

    const aliceMatch = h.startMatch(ALICE, BOT);
    h.startMatch(BOB, BOT);
    await flushMicrotasks();
    expect(h.store.getStatus(BOT)).toBe("OFFLINE");
    expect(h.emitted.map((e) => e.payload)).toEqual([
      { userId: ALICE, status: "IN_GAME", lastOnline: null },
      { userId: BOB, status: "IN_GAME", lastOnline: null },
    ]);

    h.emitted.length = 0;
    h.endMatch(aliceMatch);
    await flushMicrotasks();
    expect(h.store.getStatus(BOB)).toBe("IN_GAME");
    expect(h.emitted.map((e) => e.payload)).toEqual([
      { userId: ALICE, status: "ONLINE", lastOnline: null },
    ]);
  });

  it("stamps lastOnline on connect and when a user goes OFFLINE", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    const onConnect = h.users.get(ALICE)?.lastOnline;
    expect(onConnect).toBeInstanceOf(Date);

    h.service.handleDisconnect(ALICE, "a1");
    await flushMicrotasks();
    expect(h.users.get(ALICE)?.lastOnline).toBeInstanceOf(Date);
  });

  it("stamps active users on module destroy and ignores events afterward", async () => {
    const oldStamp = new Date("2020-01-01T00:00:00.000Z");
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();

    // Reset Alice's timestamp so we can verify onModuleDestroy batch-stamps active users.
    h.users.get(ALICE)!.lastOnline = oldStamp;

    // Shutdown catches a syncPair for Alice waiting on the database.
    const gate = deferred();
    h.gateFindUnique(gate.promise);
    h.emitFriendChange(ALICE, BOB);
    await flushMicrotasks();
    const countBefore = h.emitted.length;

    await h.service.onModuleDestroy();
    expect(h.store.getStatus(ALICE)).toBe("OFFLINE");
    const shutdownStamp = h.users.get(ALICE)?.lastOnline;
    expect(shutdownStamp).toBeInstanceOf(Date);
    expect(shutdownStamp).not.toBe(oldStamp);
    expect(h.users.get(BOB)?.lastOnline).toBeNull();

    gate.resolve();
    h.service.handleDisconnect(ALICE, "a1");
    h.startMatch(ALICE, BOB);
    await flushMicrotasks();

    expect(h.store.getStatus(ALICE)).toBe("OFFLINE");
    expect(h.emitted).toHaveLength(countBefore);
    expect(h.users.get(ALICE)?.lastOnline).toBe(shutdownStamp);
  });

  it("stores on shutdown when a user went offline if that write is still queued", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();

    // The match start waits for its friend lookup, so the offline write behind it can't run
    const gate = deferred();
    h.gateFriendLookup(gate.promise);
    const match = h.startMatch(ALICE, BOT);
    await flushMicrotasks();
    h.service.handleDisconnect(ALICE, "a1");
    const before = Date.now();
    h.endMatch(match);
    const after = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 20));

    await h.service.onModuleDestroy();
    const stored = h.users.get(ALICE)?.lastOnline?.getTime();
    expect(stored).toBeGreaterThanOrEqual(before);
    expect(stored).toBeLessThanOrEqual(after);

    gate.resolve();
    await flushMicrotasks();
    expect(h.users.get(ALICE)?.lastOnline?.getTime()).toBe(stored);
  });

  it("with a grace period, a reload sends nothing and the last tab goes OFFLINE when it ends", async () => {
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const h = createHarness(30);
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    h.emitted.length = 0;

    h.service.handleDisconnect(ALICE, "a1");
    h.service.handleConnection(ALICE, "a2");
    await sleep(60);
    expect(h.emitted).toEqual([]);

    h.service.handleDisconnect(ALICE, "a2");
    await flushMicrotasks();
    expect(h.emitted).toEqual([]);
    await sleep(60);
    expect(h.emitted.map((e) => e.payload.status)).toEqual(["OFFLINE"]);
    expect(h.emitted[0].payload.lastOnline).toBe(h.users.get(ALICE)?.lastOnline?.toISOString());
  });

  it("tells friends a user went OFFLINE even if storing lastOnline fails, and stores it on shutdown", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();
    const onConnect = h.users.get(ALICE)?.lastOnline;
    h.emitted.length = 0;

    h.failNextStampWrite();
    h.service.handleDisconnect(ALICE, "a1");
    await flushMicrotasks();

    expect(h.emitted.map((e) => e.payload.status)).toEqual(["OFFLINE"]);
    const wentOffline = h.emitted[0].payload.lastOnline;
    expect(wentOffline).not.toBeNull();
    expect(h.users.get(ALICE)?.lastOnline).toBe(onConnect);

    await h.service.onModuleDestroy();
    expect(h.users.get(ALICE)?.lastOnline?.toISOString()).toBe(wentOffline);
  });

  it("masks an ex-friend even if the friendship check of the unfriend fails", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.setAccepted(ALICE, BOB, true);
    h.service.handleConnection(ALICE, "a1");
    h.service.handleConnection(BOB, "b1");
    await flushMicrotasks();
    h.emitted.length = 0;

    h.setAccepted(ALICE, BOB, false);
    h.failNextFriendCheck();
    h.emitFriendChange(ALICE, BOB);
    await flushMicrotasks();

    const masked = { status: "OFFLINE", lastOnline: null };
    expect(h.emitted.map((e) => [e.rooms, e.payload])).toEqual(
      expect.arrayContaining([
        [[userChannel(BOB)], { userId: ALICE, ...masked }],
        [[userChannel(ALICE)], { userId: BOB, ...masked }],
      ]),
    );
    expect(h.emitted).toHaveLength(2);
  });

  it("does not leave a new friend on the mask after a failed friendship check", async () => {
    const h = createHarness();
    h.addUser(ALICE);
    h.addUser(BOB);
    h.service.handleConnection(ALICE, "a1");
    await flushMicrotasks();

    h.setAccepted(ALICE, BOB, true);
    h.failNextFriendCheck();
    h.emitFriendChange(ALICE, BOB);
    await flushMicrotasks();
    h.emitted.length = 0;

    // Both jobs find ONLINE, the status Alice broadcast before Bob was a friend
    h.endMatch(h.startMatch(ALICE, BOT));
    await flushMicrotasks();

    const forBob = h.emitted.filter((e) => e.rooms.includes(userChannel(BOB)));
    expect(forBob.map((e) => e.payload)).toEqual([{ userId: ALICE, status: "ONLINE", lastOnline: null }]);
  });
});
