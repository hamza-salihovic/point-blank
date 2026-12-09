import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { CHAT_CONVERSATION_CAP, CHAT_RATE_LIMIT, CHAT_RETENTION_DAYS } from "@pointblank/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ChatCleanup } from "../src/chat/chat-cleanup";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { chatHarness, type User } from "./chat-helpers";
import { listen, settle } from "./socket-client";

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
