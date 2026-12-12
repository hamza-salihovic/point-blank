import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import type { ChatErrorCode, ChatErrorPayload, ChatMessagePayload } from "@pointblank/shared";
import request from "supertest";
import { expect } from "vitest";
import { AUTH_COOKIE } from "../src/auth/auth-cookie";
import { FriendshipStatus } from "../src/generated/prisma/enums";
import { PrismaService } from "../src/prisma/prisma.service";
import { TestPlayer } from "./socket-client";

export type User = { id: string; username: string; cookie: string };

// Helpers for the chat e2e files. `context` is read on every call, because the app and
// its url only exist once the file's beforeAll has run.
export function chatHarness(context: () => { app: INestApplication; url: string }) {
  // Signs like the app does (JWT_SECRET comes from vitest.config.e2e.mts)
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  const sockets: TestPlayer[] = [];
  const prisma = () => context().app.get(PrismaService);

  // A user in the database with a session cookie ("name=value"), without going through
  // register: these tests are about chat, not about auth
  async function user(username: string): Promise<User> {
    const { id } = await prisma().user.create({
      data: { username, email: `${username}@example.com`, passwordHash: "not a real hash" },
    });
    const token = await jwt.signAsync({ sub: id });
    return { id, username, cookie: `${AUTH_COOKIE}=${token}` };
  }

  // One more tab of that user
  async function tab(owner: User): Promise<TestPlayer> {
    const socket = await TestPlayer.connect(context().url, owner.cookie);
    sockets.push(socket);
    return socket;
  }

  // For afterEach
  function disconnectAll(): void {
    for (const socket of sockets.splice(0)) {
      socket.disconnect();
    }
  }

  function http() {
    return request(context().app.getHttpServer());
  }

  // Sends over the socket and resolves with the sender's own copy of the delivered message.
  // Waits for that copy specifically: in a conversation going both ways, the next
  // chat:message on the sender's socket can be the other user's earlier message.
  function send(from: TestPlayer, to: User, content: string): Promise<ChatMessagePayload> {
    const own = new Promise<ChatMessagePayload>((resolve, reject) => {
      const timer = setTimeout(() => {
        from.socket.off("chat:message", onMessage);
        reject(new Error(`No own copy of "${content}" within 2000ms`));
      }, 2000);
      function onMessage(message: ChatMessagePayload) {
        if (message.recipientUserId === to.id && message.content === content.trim()) {
          clearTimeout(timer);
          from.socket.off("chat:message", onMessage);
          resolve(message);
        }
      }
      from.socket.on("chat:message", onMessage);
    });
    from.emit("chat:send", { recipientUserId: to.id, content });
    return own;
  }

  async function refused(from: TestPlayer, recipientUserId: string, code: ChatErrorCode) {
    const error = await from.send<ChatErrorPayload>(
      "chat:send",
      { recipientUserId, content: "hello?" },
      "chat:error",
    );
    expect(error.code, "chat:error code").toBe(code);
    expect(typeof error.message, "chat:error message").toBe("string");
  }

  async function block(requester: User, target: User): Promise<void> {
    await prisma().friendship.create({
      data: { requesterId: requester.id, targetId: target.id, status: FriendshipStatus.BLOCKED },
    });
  }

  return { user, tab, disconnectAll, http, send, refused, block };
}
