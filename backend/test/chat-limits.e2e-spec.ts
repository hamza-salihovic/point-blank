import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { CHAT_CONVERSATION_CAP, CHAT_RATE_LIMIT, CHAT_RETENTION_DAYS } from "@pointblank/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatCleanup } from "../src/chat/chat-cleanup";
import { READ_RATE_LIMIT, TYPING_RATE_LIMIT } from "../src/chat/chat-rate-limit";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { chatHarness, type User } from "./chat-helpers";
import { listen, settle, type TestPlayer } from "./socket-client";

// What the chat keeps and how fast it lets you send (#33), with the real limits

let app: INestApplication;
let prisma: PrismaService;
let url: string;
const { user, tab, disconnectAll, http, send, refused } = chatHarness(() => ({ app, url }));

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
  url = await listen(app);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDatabase(app);
});

afterEach(() => {
  vi.useRealTimers();
  disconnectAll();
});

// Both directions of one conversation, oldest first
function conversation(a: User, b: User) {
  return prisma.chatMessage.findMany({
    where: {
      OR: [
        { senderId: a.id, recipientId: b.id },
        { senderId: b.id, recipientId: a.id },
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
}

// `count` messages alternating between a and b, one second apart, ending a minute ago
async function seed(a: User, b: User, count: number): Promise<void> {
  const end = Date.now() - 60_000;
  await prisma.chatMessage.createMany({
    data: Array.from({ length: count }, (_, i) => ({
      senderId: i % 2 === 0 ? a.id : b.id,
      recipientId: i % 2 === 0 ? b.id : a.id,
      content: `seeded ${i}`,
      createdAt: new Date(end - (count - 1 - i) * 1_000),
    })),
  });
}

describe("send rate", () => {
  it("refuses the send past the limit, counted across the user's tabs, to the sender only", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    const aliceOtherTab = await tab(alice);
    const bobTab = await tab(bob);

    for (let i = 0; i < CHAT_RATE_LIMIT.messages; i++) {
      await send(i % 2 === 0 ? aliceTab : aliceOtherTab, bob, `burst ${i}`);
    }
    await refused(aliceTab, bob.id, "RATE_LIMITED");
    await settle();

    expect(await prisma.chatMessage.count(), "messages stored").toBe(CHAT_RATE_LIMIT.messages);
    expect(
      bobTab.received.filter((r) => r.event === "chat:error"),
      "bob gets no chat:error",
    ).toEqual([]);
    expect((await send(bobTab, alice, "bob has his own limit")).content, "bob").toBe(
      "bob has his own limit",
    );
  });

  // The limit is checked first, so a refusal that tells something (does this user exist,
  // is there a block) uses a slot too: probing ids or blocks is as slow as sending
  it("counts a send refused for any reason other than the limit itself", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);

    for (let i = 0; i < CHAT_RATE_LIMIT.messages; i++) {
      if (i % 2 === 0) {
        await refused(aliceTab, alice.id, "SELF_MESSAGE");
      } else {
        await refused(aliceTab, randomUUID(), "RECIPIENT_NOT_FOUND");
      }
    }
    await refused(aliceTab, bob.id, "RATE_LIMITED");
    await settle();

    expect(await prisma.chatMessage.count(), "messages stored").toBe(0);
  });
});

// Only Date is faked: the limit windows move when the test says so, sockets keep real timers
describe("typing and receipt rates", () => {
  function seen(player: TestPlayer, event: string): number {
    return player.received.filter((r) => r.event === event).length;
  }

  it("drops typing past its limit across the user's tabs, leaves their receipts and DMs alone, and recovers", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    const aliceOtherTab = await tab(alice);
    const bobTab = await tab(bob);
    const unread = await send(bobTab, alice, "unread");
    vi.useFakeTimers({ toFake: ["Date"] });

    for (let i = 0; i <= TYPING_RATE_LIMIT.messages; i++) {
      (i % 2 === 0 ? aliceTab : aliceOtherTab).emit("chat:typing", { recipientUserId: bob.id });
    }
    await settle();
    expect(seen(bobTab, "chat:typing"), "typing pulses relayed").toBe(TYPING_RATE_LIMIT.messages);

    const receipt = await aliceTab.send<{ messageIds: string[] }>(
      "chat:read",
      { senderUserId: bob.id, messageIds: [unread.id] },
      "chat:read",
    );
    expect(receipt.messageIds, "alice's receipt").toEqual([unread.id]);
    expect((await send(aliceTab, bob, "still sending")).content, "alice's DM").toBe("still sending");

    vi.setSystemTime(Date.now() + TYPING_RATE_LIMIT.windowMs);
    const typing = bobTab.next("chat:typing");
    aliceTab.emit("chat:typing", { recipientUserId: bob.id });
    expect(await typing, "typing after the window").toEqual({ senderUserId: alice.id });
  });

  it("drops receipts past their limit across the user's tabs, leaves their typing and DMs alone, and recovers", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    const bobTab = await tab(bob);
    const bobOtherTab = await tab(bob);
    const first = await send(aliceTab, bob, "first");
    vi.useFakeTimers({ toFake: ["Date"] });

    // Only the first one changes anything, but every one counts
    for (let i = 0; i < READ_RATE_LIMIT.messages; i++) {
      (i % 2 === 0 ? bobTab : bobOtherTab).emit("chat:read", { senderUserId: alice.id, messageIds: [first.id] });
    }
    const second = await send(aliceTab, bob, "second");
    bobTab.emit("chat:read", { senderUserId: alice.id, messageIds: [second.id] });

    const typing = aliceTab.next("chat:typing");
    bobTab.emit("chat:typing", { recipientUserId: alice.id });
    expect(await typing, "bob's typing").toEqual({ senderUserId: bob.id });
    expect((await send(bobTab, alice, "still sending")).content, "bob's DM").toBe("still sending");
    await settle();
    expect(seen(aliceTab, "chat:read"), "receipts relayed").toBe(1);
    expect((await prisma.chatMessage.findUniqueOrThrow({ where: { id: second.id } })).readAt, "second").toBeNull();

    vi.setSystemTime(Date.now() + READ_RATE_LIMIT.windowMs);
    const receipt = await bobTab.send<{ messageIds: string[] }>(
      "chat:read",
      { senderUserId: alice.id, messageIds: [second.id] },
      "chat:read",
    );
    expect(receipt.messageIds, "receipt after the window").toEqual([second.id]);
  });
});

describe("conversation cap", () => {
  it("keeps the newest messages of a conversation and deletes the oldest on send", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    await seed(alice, bob, CHAT_CONVERSATION_CAP);
    await seed(alice, carol, 3);
    const [oldest] = await conversation(alice, bob);

    const aliceTab = await tab(alice);
    const latest = await send(aliceTab, bob, "one too many");

    const kept = await conversation(alice, bob);
    expect(kept, "alice and bob").toHaveLength(CHAT_CONVERSATION_CAP);
    expect(kept.map((m) => m.id), "oldest deleted").not.toContain(oldest.id);
    expect(kept[kept.length - 1].id, "newest kept").toBe(latest.id);
    expect(await conversation(alice, carol), "alice and carol untouched").toHaveLength(3);
  });
});

describe("cleanup", () => {
  const DAY = 24 * 60 * 60 * 1_000;

  // One message from a to b, `days` days before `now`
  function aged(a: User, b: User, content: string, now: Date, days: number) {
    return prisma.chatMessage.create({
      data: { senderId: a.id, recipientId: b.id, content, createdAt: new Date(now.getTime() - days * DAY) },
    });
  }

  it("deletes the messages older than the retention period and keeps the rest", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    const now = new Date();
    await aged(alice, bob, "expired", now, CHAT_RETENTION_DAYS + 1);
    await aged(bob, alice, "expired too", now, CHAT_RETENTION_DAYS + 1);
    const recent = await aged(alice, bob, "recent", now, CHAT_RETENTION_DAYS - 1);
    await aged(carol, alice, "all of carol's are expired", now, CHAT_RETENTION_DAYS + 2);

    const deleted = await app.get(ChatCleanup).purgeExpired(now);

    expect(deleted, "deleted count").toBe(3);
    expect((await prisma.chatMessage.findMany()).map((m) => m.id), "kept").toEqual([recent.id]);
    const res = await http().get("/api/chat").set("Cookie", alice.cookie).expect(200);
    expect(
      (res.body as { partner: { username: string } }[]).map((c) => c.partner.username),
      "carol's conversation is gone from alice's list",
    ).toEqual(["bob"]);
  });
});
