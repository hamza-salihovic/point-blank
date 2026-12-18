import type { INestApplication } from "@nestjs/common";
import {
  CHAT_CONVERSATION_CAP,
  chatConversationSchema,
  chatMessageSchema,
  chatReceiptSchema,
  formatGameInvite,
  parseGameInvite,
  type GameUpdatesPayload,
  type LobbyRoomPayload,
  type MatchResult,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GameEventBus } from "../src/game/events";
import { MATCH_HISTORY_DIR } from "../src/game/gameRecorder.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { chatHarness, type User } from "./chat-helpers";
import { listen, settle, type TestPlayer } from "./socket-client";

let app: INestApplication;
let url: string;
let dir: string;
const { user, tab, disconnectAll, http, send, block } = chatHarness(() => ({ app, url }));

async function start() {
  app = await createTestApp((builder) => builder.overrideProvider(MATCH_HISTORY_DIR).useValue(dir));
  url = await listen(app);
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "chat-match-"));
  await start();
  await resetDatabase(app);
});

afterEach(async () => {
  vi.useRealTimers();
  disconnectAll();
  await app.close();
  rmSync(dir, { recursive: true, force: true });
});

async function history(me: User, partner: User) {
  const res = await http().get(`/api/chat/${partner.id}`).set("Cookie", me.cookie).expect(200);
  return chatMessageSchema.array().parse(res.body);
}

it("sends a typing pulse only to the partner's tabs and never stores it", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  const a = await tab(alice);
  const other = await tab(await user("carol"));
  const copies = [(await tab(bob)).next("chat:typing"), (await tab(bob)).next("chat:typing")];
  a.emit("chat:typing", { recipientUserId: bob.id, senderUserId: randomUUID(), content: "draft" });
  expect(await Promise.all(copies)).toEqual([{ senderUserId: alice.id }, { senderUserId: alice.id }]);
  await settle();
  expect([...a.eventsSince(0), ...other.eventsSince(0)]).not.toContain("chat:typing");
  expect(await history(alice, bob)).toEqual([]);
});

it("only the recipient can mark selected incoming DMs read, once across tabs", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  const carol = await user("carol");
  const a = await tab(alice);
  const b = await tab(bob);
  const b2 = await tab(bob);
  const c = await tab(carol);
  const first = await send(a, bob, "one");
  const second = await send(a, bob, "two");
  const unread = await send(a, bob, "below the fold");
  const foreign = await send(a, carol, "private");
  const outgoing = await send(b, alice, "reply");
  const copies = [a, b, b2].map((t) => t.next("chat:read"));
  const payload = {
    senderUserId: alice.id,
    recipientUserId: carol.id,
    messageIds: [first.id, second.id, foreign.id, outgoing.id, randomUUID()],
  };
  b.emit("chat:read", payload);
  b2.emit("chat:read", payload);
  const [raw, copy, other] = await Promise.all(copies);
  const receipt = chatReceiptSchema.parse(raw);
  expect(receipt).toMatchObject({ senderUserId: alice.id, recipientUserId: bob.id });
  expect(receipt.messageIds.sort()).toEqual([first.id, second.id].sort());
  expect(copy).toEqual(raw);
  expect(other).toEqual(raw);
  await settle();
  expect(a.eventsSince(0).filter((event) => event === "chat:read")).toHaveLength(1);
  expect(c.eventsSince(0)).not.toContain("chat:read");
  expect(await history(alice, carol)).toEqual([foreign]);
  const messages = await history(alice, bob);
  expect(messages).toContainEqual(outgoing);
  expect(messages).toContainEqual(unread);
  expect(messages).toContainEqual({ ...first, readAt: receipt.readAt });
  expect(messages).toContainEqual({ ...second, readAt: receipt.readAt });
});

it("ignores forged metadata and suppresses typing and receipts across either side of a block", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  const a = await tab(alice);
  const b = await tab(bob);
  const msg = chatMessageSchema.parse(await a.send("chat:send", {
    recipientUserId: bob.id, content: "Match started",
    system: { type: "match_start", matchId: randomUUID() }, readAt: new Date().toISOString(),
  }, "chat:message"));
  expect(msg.system).toBeUndefined();
  expect(msg.readAt).toBeUndefined();
  const reply = await send(b, alice, "hi");
  await block(alice, bob);
  a.emit("chat:typing", { recipientUserId: bob.id });
  b.emit("chat:typing", { recipientUserId: alice.id });
  b.emit("chat:read", { senderUserId: alice.id, messageIds: [msg.id] });
  a.emit("chat:read", { senderUserId: bob.id, messageIds: [reply.id] });
  await settle();
  expect([...a.eventsSince(0), ...b.eventsSince(0)].filter((e) => e !== "chat:message")).toEqual([]);
  expect((await history(alice, bob)).every((m) => !m.readAt && !m.system)).toBe(true);
});

it("validates typing and read input before accessing the thread", async () => {
  const a = await tab(await user("alice"));
  const senderUserId = randomUUID();
  expect(await a.send("chat:typing", { recipientUserId: "bob" }, "exception"))
    .toMatchObject({ message: "Validation failed" });
  for (const messageIds of [[], ["invalid"], Array(CHAT_CONVERSATION_CAP + 1).fill(randomUUID())]) {
    expect(await a.send("chat:read", { senderUserId, messageIds }, "exception"))
      .toMatchObject({ message: "Validation failed" });
  }
});

function systemLines(player: TestPlayer) {
  const lines = () => player.received
    .filter(({ event }) => event === "chat:message")
    .map(({ payload }) => chatMessageSchema.parse(payload))
    .filter((m) => m.system);
  return player.waitFor(() => lines().length >= 2 && lines(), "match notifications");
}

it("persists the invite, receipt and ordered system lines for both participants across a restart", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  const a = await tab(alice);
  const b = await tab(bob);
  const c = await tab(await user("carol"));
  const room = { roomId: "inv-102" };
  await a.send("lobby:create_room", room, "lobby:room_created");
  const delivered = b.next("chat:message");
  const invite = await send(a, bob, formatGameInvite(room.roomId));
  const roomId = parseGameInvite(chatMessageSchema.parse(await delivered).content);
  const receipt = chatReceiptSchema.parse(await b.send("chat:read", {
    senderUserId: alice.id, messageIds: [invite.id],
  }, "chat:read"));

  const opening = a.next<GameUpdatesPayload>("game:updates");
  const { matchId } = await b.send<GameUpdatesPayload>("lobby:join_room", { roomId }, "game:updates");
  expect((await opening).matchId).toBe(matchId);
  b.emit("lobby:leave_room", room);
  const [started, ended] = await systemLines(a);
  expect(started.system).toEqual({ type: "match_start", matchId });
  expect(ended.system).toMatchObject({
    type: "match_end", matchId, result: { kind: "forfeit", winnerId: alice.id },
  });
  expect(await systemLines(b)).toEqual([started, ended]);
  expect(c.eventsSince(0)).not.toContain("chat:message");
  b.emit("chat:read", { senderUserId: alice.id, messageIds: [started.id, ended.id] });
  await settle();
  expect(b.eventsSince(0).filter((e) => e === "chat:read")).toHaveLength(1);

  disconnectAll();
  await app.close();
  await start();
  const expected = [ended, started, { ...invite, readAt: receipt.readAt }];
  expect(await history(alice, bob)).toEqual(expected);
  expect(await history(bob, alice)).toEqual(expected);
  const res = await http().get("/api/chat").set("Cookie", alice.cookie).expect(200);
  expect(chatConversationSchema.array().parse(res.body)[0].lastMessage).toEqual(ended);
});

it.each(["completed", "terminated"] as const)("relays the public %s result without the dealer seed", async (kind) => {
  const alice = await user("alice");
  const bob = await user("bob");
  const a = await tab(alice);
  const match = {
    matchId: randomUUID(), roomId: "public-result",
    players: [alice.id, bob.id] as const, startedAt: new Date(),
  };
  const result: MatchResult = kind === "terminated"
    ? { kind, reason: "server_error" }
    : { kind, winnerId: bob.id, roundWins: { [alice.id]: 1, [bob.id]: 2 } };
  app.get(GameEventBus).publishAll([
    ["matchStarted", { match, seed: 123 }],
    ["matchEnded", { match, result, endedAt: new Date(), durationMs: 0 }],
  ]);

  const [start, end] = await systemLines(a);
  expect(start.system).toEqual({ type: "match_start", matchId: match.matchId });
  expect(end.system).toEqual({ type: "match_end", matchId: match.matchId, result });
  expect(a.received.filter((r) => r.event === "chat:message").map((r) => r.payload))
    .toEqual([start, end]);
});

// History sorts by createdAt, and a random id breaks ties: equal stamps could show the result
// first, whether the result comes while the start is being stored or after it was stored
it.each([
  ["while the start is being stored", false],
  ["after the start was stored", true],
] as const)("stores a result after its start in the same millisecond, %s", async (_, startFirst) => {
  const alice = await user("alice");
  const bob = await user("bob");
  const a = await tab(alice);
  const match = {
    matchId: randomUUID(), roomId: "same-millisecond",
    players: [alice.id, bob.id] as const, startedAt: new Date(),
  };
  const bus = app.get(GameEventBus);
  vi.useFakeTimers({ toFake: ["Date"] }); // the clock stands still for both writes
  bus.publish("matchStarted", { match, seed: 1 });
  if (startFirst) await a.next("chat:message");
  bus.publish("matchEnded", {
    match, result: { kind: "terminated", reason: "server_error" }, endedAt: new Date(), durationMs: 0,
  });

  const [start, end] = await systemLines(a);
  expect(Date.parse(end.createdAt)).toBeGreaterThan(Date.parse(start.createdAt));
  vi.useRealTimers();
  expect(await history(alice, bob)).toEqual([end, start]);
  const res = await http().get("/api/chat").set("Cookie", alice.cookie).expect(200);
  expect(chatConversationSchema.array().parse(res.body)[0].lastMessage).toEqual(end);
});

it("creates no chat for a bot or a blocked pair", async () => {
  const alice = await user("alice");
  const bob = await user("bob");
  await block(bob, alice);
  const a = await tab(alice);
  const b = await tab(bob);
  const botRoom = await a.send<LobbyRoomPayload>("lobby:play_bot", {}, "lobby:room_created");
  await a.send("lobby:leave_room", botRoom, "lobby:room_left");
  const room = { roomId: "blocked" };
  await a.send("lobby:create_room", room, "lobby:room_created");
  await b.send("lobby:join_room", room, "game:updates");
  await b.send("lobby:leave_room", room, "lobby:room_left");
  await settle();
  expect([...a.eventsSince(0), ...b.eventsSince(0)]).not.toContain("chat:message");
  expect(await app.get(PrismaService).chatMessage.count()).toBe(0);
});
