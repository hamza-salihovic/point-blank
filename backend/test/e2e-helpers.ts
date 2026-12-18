import type { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import request from "supertest";
import { AUTH_COOKIE } from "../src/auth/auth-cookie";
import { FriendshipStatus } from "../src/generated/prisma/enums";
import { PrismaService } from "../src/prisma/prisma.service";
import { TestPlayer } from "./socket-client";

export type User = { id: string; username: string; cookie: string };

// Shared e2e helpers for authenticated users, Socket.IO tabs, HTTP calls, and friendships.
// `context` is read on every call because the app and its url only exist after beforeAll.
export function e2eHarness(context: () => { app: INestApplication; url: string }) {
  // Signs like the app does (JWT_SECRET comes from vitest.config.e2e.mts)
  const jwt = new JwtService({ secret: process.env.JWT_SECRET });
  const sockets: TestPlayer[] = [];
  const prisma = () => context().app.get(PrismaService);

  // A user in the database with a session cookie ("name=value"), without going through register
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

  async function block(requester: User, target: User): Promise<void> {
    await prisma().friendship.create({
      data: { requesterId: requester.id, targetId: target.id, status: FriendshipStatus.BLOCKED },
    });
  }

  return { user, tab, disconnectAll, http, block };
}
