import type { INestApplication } from "@nestjs/common";
import {
  CHAT_HISTORY_PAGE_SIZE,
  CHAT_MESSAGE_MAX_LENGTH,
  chatConversationSchema,
  chatMessageSchema,
  type ChatMessagePayload,
  type LobbyRoomPayload,
} from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SEND_RATE_LIMIT } from "../src/chat/chat-rate-limit";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { chatHarness } from "./chat-helpers";
import { listen, settle, TestPlayer } from "./socket-client";

// Direct messages (#33): the real app on the test database, driven by real sockets and HTTP.
// The send rate limit is lifted here, since several tests send in quick bursts;
// chat-limits.e2e-spec.ts runs with the real limits.

let app: INestApplication;
let prisma: PrismaService;
let url: string;
const { user, tab, disconnectAll, http, send, refused, block } = chatHarness(() => ({ app, url }));

beforeAll(async () => {
  app = await createTestApp((builder) =>
    builder.overrideProvider(SEND_RATE_LIMIT).useValue({ messages: 1_000, windowMs: 1_000 }),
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

afterEach(() => {
  disconnectAll();
});

describe("chat:send", () => {
  it("delivers to every tab of the recipient and of the sender, and stores the message", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    const aliceOtherTab = await tab(alice);
    const bobTab = await tab(bob);

    const toBob = bobTab.next<ChatMessagePayload>("chat:message");
    const toAliceOtherTab = aliceOtherTab.next<ChatMessagePayload>("chat:message");
    const own = await send(aliceTab, bob, "  hi bob  ");

    expect(chatMessageSchema.parse(own), "sender's copy").toMatchObject({
      senderUserId: alice.id,
      recipientUserId: bob.id,
      content: "hi bob", // chatSendSchema trims
    });
    expect(await toBob, "recipient's copy").toEqual(own);
    expect(await toAliceOtherTab, "sender's other tab").toEqual(own);
    expect(await prisma.chatMessage.count({ where: { id: own.id } }), "stored").toBe(1);
  });

  it("delivers nothing to a third user", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    const aliceTab = await tab(alice);
    await tab(bob);
    const carolTab = await tab(carol);

    await send(aliceTab, bob, "just for bob");
    await settle();

    expect(carolTab.received.map((r) => r.event), "carol's events").not.toContain("chat:message");
  });

  it("refuses a message to yourself, to an unknown user, or across a block, to the sender only, storing nothing", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    const aliceTab = await tab(alice);
    const bobTab = await tab(bob);
    const carolTab = await tab(carol);
    await block(alice, bob); // alice blocked bob
    await block(carol, alice); // carol blocked alice

    await refused(aliceTab, alice.id, "SELF_MESSAGE");
    await refused(aliceTab, randomUUID(), "RECIPIENT_NOT_FOUND");
    await refused(aliceTab, bob.id, "BLOCKED"); // to someone you blocked
    await refused(bobTab, alice.id, "BLOCKED"); // to someone who blocked you
    await refused(aliceTab, carol.id, "BLOCKED"); // to someone who blocked you
    await settle();

    expect(await prisma.chatMessage.count(), "messages stored").toBe(0);
    expect(bobTab.received.map((r) => r.event), "bob's events").toEqual(["chat:error"]);
    expect(carolTab.received.map((r) => r.event), "carol's events").toEqual([]);
  });

  it("answers an invalid payload with exception, like every other event", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);

    for (const payload of [
      { recipientUserId: bob.id, content: "   " },
      { recipientUserId: bob.id, content: "x".repeat(CHAT_MESSAGE_MAX_LENGTH + 1) },
      { recipientUserId: "bob", content: "hi" },
    ]) {
      const error = await aliceTab.send<{ message: string }>("chat:send", payload, "exception");
      expect(error.message, JSON.stringify(payload).slice(0, 60)).toBe("Validation failed");
    }
    expect(await prisma.chatMessage.count(), "messages stored").toBe(0);
  });

  it("accepts a message of exactly the maximum length, counted after trimming", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);

    const longest = "x".repeat(CHAT_MESSAGE_MAX_LENGTH);
    expect((await send(aliceTab, bob, `  ${longest}  `)).content, "delivered").toBe(longest);
  });

  it("shares the socket with the game: one handshake, both gateways answer", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    await tab(bob);

    const roomId = "chat-and-game"; // roomIdSchema: at most 20 characters
    const created = await aliceTab.send<LobbyRoomPayload>("lobby:create_room", { roomId }, "lobby:room_created");
    expect(created.roomId, "game gateway").toBe(roomId);
    expect((await send(aliceTab, bob, "still here")).content, "chat gateway").toBe("still here");
  });

  it("refuses a socket without a session", async () => {
    await expect(TestPlayer.connect(url), "no cookie").rejects.toThrow("Unauthorized");
  });
});

describe("GET /api/chat/:userId", () => {
  it("needs a session", async () => {
    await http().get(`/api/chat/${randomUUID()}`).expect(401);
  });

  it("returns both directions, newest first, and pages back with before", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    const bobTab = await tab(bob);

    const total = CHAT_HISTORY_PAGE_SIZE + 5;
    const sent: ChatMessagePayload[] = [];
    for (let i = 0; i < total; i++) {
      sent.push(i % 2 === 0 ? await send(aliceTab, bob, `a${i}`) : await send(bobTab, alice, `b${i}`));
    }

    const first = await http().get(`/api/chat/${bob.id}`).set("Cookie", alice.cookie).expect(200);
    const firstPage = first.body as ChatMessagePayload[];
    expect(firstPage, "first page size").toHaveLength(CHAT_HISTORY_PAGE_SIZE);

    const before = firstPage[firstPage.length - 1].id;
    const second = await http()
      .get(`/api/chat/${bob.id}?before=${before}`)
      .set("Cookie", alice.cookie)
      .expect(200);
    const secondPage = second.body as ChatMessagePayload[];

    // createdAt has millisecond precision, and this loop sends several messages per
    // millisecond: within one millisecond the id decides the order, so the test checks
    // the time order and that the pages split the conversation without gap or overlap
    const both = [...firstPage, ...secondPage];
    const times = both.map((m) => Date.parse(m.createdAt));
    expect(times, "newest first, across both pages").toEqual([...times].sort((a, b) => b - a));
    expect(new Set(both.map((m) => m.id)), "every message exactly once").toEqual(
      new Set(sent.map((m) => m.id)),
    );
    expect(both, "no duplicates").toHaveLength(total);

    // bob sees the same conversation
    const fromBob = await http().get(`/api/chat/${alice.id}`).set("Cookie", bob.cookie).expect(200);
    expect((fromBob.body as ChatMessagePayload[]).map((m) => m.id), "bob's first page").toEqual(
      firstPage.map((m) => m.id),
    );
  });

  it("never shows someone else's conversation", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    const aliceTab = await tab(alice);
    const message = await send(aliceTab, bob, "private");

    const carolWithBob = await http().get(`/api/chat/${bob.id}`).set("Cookie", carol.cookie).expect(200);
    expect(carolWithBob.body, "carol with bob").toEqual([]);

    // a message id from alice and bob's conversation pages nothing of carol's
    const foreignCursor = await http()
      .get(`/api/chat/${bob.id}?before=${message.id}`)
      .set("Cookie", carol.cookie)
      .expect(200);
    expect(foreignCursor.body, "carol with alice's cursor").toEqual([]);
  });

  it("answers an empty page for a cursor that no longer exists", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    await send(aliceTab, bob, "older");
    const cursor = await send(aliceTab, bob, "deleted later");
    await prisma.chatMessage.delete({ where: { id: cursor.id } });

    const res = await http().get(`/api/chat/${bob.id}?before=${cursor.id}`).set("Cookie", alice.cookie).expect(200);
    expect(res.body, "nothing after a vanished cursor").toEqual([]);
  });

  it("keeps the history readable after a block", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const aliceTab = await tab(alice);
    await send(aliceTab, bob, "before the block");
    await block(bob, alice);

    const res = await http().get(`/api/chat/${alice.id}`).set("Cookie", bob.cookie).expect(200);
    expect((res.body as ChatMessagePayload[]).map((m) => m.content), "bob's history").toEqual([
      "before the block",
    ]);
  });

  it("answers 400 for a malformed user id or before, and [] for an unknown user", async () => {
    const alice = await user("alice");
    await http().get("/api/chat/bob").set("Cookie", alice.cookie).expect(400);
    await http().get(`/api/chat/${randomUUID()}?before=nope`).set("Cookie", alice.cookie).expect(400);
    const unknown = await http().get(`/api/chat/${randomUUID()}`).set("Cookie", alice.cookie).expect(200);
    expect(unknown.body, "unknown user").toEqual([]);
  });
});

describe("GET /api/chat", () => {
  it("needs a session", async () => {
    await http().get("/api/chat").expect(401);
  });

  it("lists every partner once, friends or not, with the last message, most recent first", async () => {
    const alice = await user("alice");
    const bob = await user("bob");
    const carol = await user("carol");
    const dave = await user("dave");
    const aliceTab = await tab(alice);
    const bobTab = await tab(bob);
    const carolTab = await tab(carol);

    await send(aliceTab, bob, "hi bob");
    await send(carolTab, alice, "hi alice, we're not friends");
    const lastWithBob = await send(bobTab, alice, "hi alice");
    await send(bobTab, carol, "not alice's business");
    await prisma.user.update({ where: { id: bob.id }, data: { avatarUrl: "/avatars/bob.png" } });

    const res = await http().get("/api/chat").set("Cookie", alice.cookie).expect(200);
    const conversations = chatConversationSchema.array().parse(res.body);
    expect(
      conversations.map((c) => [c.partner.username, c.lastMessage.content]),
      "alice's conversations",
    ).toEqual([
      ["bob", "hi alice"],
      ["carol", "hi alice, we're not friends"],
    ]);
    // The same shape as GET /api/friends, so a partner who isn't a friend has an avatar too
    expect(res.body.map((c: { partner: unknown }) => c.partner), "partners").toEqual([
      {
        id: bob.id,
        username: "bob",
        avatarUrl: "/avatars/bob.png",
        presence: { status: "ONLINE", lastOnline: null },
      },
      {
        id: carol.id,
        username: "carol",
        avatarUrl: null,
        presence: { status: "ONLINE", lastOnline: null },
      },
    ]);
    expect(conversations[0].lastMessage, "last message with bob").toEqual(lastWithBob);

    const none = await http().get("/api/chat").set("Cookie", dave.cookie).expect(200);
    expect(none.body, "dave has none").toEqual([]);
  });
});
