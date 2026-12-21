import { sessionCookie, cookieHeader } from "./session-cookie";
import type { INestApplication } from "@nestjs/common";
import type { AuthUser, LobbyRoomUpdatedPayload } from "@pointblank/shared";
import bcrypt from "bcryptjs";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { AUTH_EMAIL_LIMIT, AUTH_IP_LIMIT, AUTH_LIMIT_MESSAGE } from "../src/auth/auth.module";
import { AUTH_COOKIE, AUTH_TTL_SECONDS } from "../src/auth/auth-cookie";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { listen, TestPlayer } from "./socket-client";

const PLAYER = {
  username: "new_player",
  email: "new.player@example.com",
  password: "correct horse battery",
};

let app: INestApplication;
let prisma: PrismaService;

function http() {
  return request(app.getHttpServer());
}

function register(body: object = PLAYER) {
  return http().post("/api/auth/register").send(body);
}

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDatabase(app);
});

describe.each(["login", "register"])("POST /api/auth/%s limits", route => {
  // Omit the password to exercise the guards without paying for bcrypt.
  function attempt(email: string, ip: string) {
    return http().post(`/api/auth/${route}`).set("X-Forwarded-For", ip).send({ email });
  }

  it("limits a normalized email across IPs", async () => {
    for (let i = 1; i <= AUTH_EMAIL_LIMIT; i++) {
      await attempt(PLAYER.email, `192.0.2.${i}`).expect(400);
    }
    const res = await attempt(` ${PLAYER.email.toUpperCase()} `, "192.0.2.99").expect(429);
    expect(res.body.message).toBe(AUTH_LIMIT_MESSAGE);
    await attempt("other@example.com", "192.0.2.99").expect(400);
  });

  it("limits the nearest forwarded IP across emails", async () => {
    for (let i = 1; i <= AUTH_IP_LIMIT; i++) {
      await attempt(`user${i}@example.com`, `192.0.2.${i}, 192.0.2.99`).expect(400);
    }
    const res = await attempt(PLAYER.email, "192.0.2.99").expect(429);
    expect(res.body.message).toBe(AUTH_LIMIT_MESSAGE);
    await attempt(PLAYER.email, "192.0.2.100").expect(400);
  });
});

describe("POST /api/auth/register", () => {
  it("creates the user, logs them in, and never returns the password hash", async () => {
    const res = await register().expect(201);

    expect(res.body).toEqual({
      id: expect.any(String),
      username: PLAYER.username,
      email: PLAYER.email,
    });

    const cookie = sessionCookie(res);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain(`Max-Age=${AUTH_TTL_SECONDS}`);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: (res.body as AuthUser).id },
    });
    expect(stored.passwordHash).not.toContain(PLAYER.password);
    await expect(bcrypt.compare(PLAYER.password, stored.passwordHash ?? "")).resolves.toBe(true);
  });

  it("stores username and email lowercased, so case variants are the same account", async () => {
    const res = await register({
      ...PLAYER,
      username: "New_Player",
      email: "New.Player@Example.COM",
    }).expect(201);
    expect(res.body).toMatchObject({ username: PLAYER.username, email: PLAYER.email });

    await register({ ...PLAYER, username: "NEW_PLAYER", email: "other@example.com" }).expect(409);
    await register({ ...PLAYER, username: "other_player", email: "NEW.PLAYER@example.com" }).expect(409);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it("answers 409 to the loser of two parallel registrations", async () => {
    const results = await Promise.all([register(), register()]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    await expect(prisma.user.count()).resolves.toBe(1);
  });

  it("rejects an invalid body with 400 and the Zod issues, and creates nothing", async () => {
    const res = await register({ username: "x", email: "not-an-email", password: "short" }).expect(400);

    expect(res.body.message).toBe("Validation failed");
    const fields = (res.body.issues as { path: string[] }[]).map((issue) => issue.path[0]);
    expect(fields).toEqual(["username", "email", "password"]);
    expect(res.headers["set-cookie"]).toBeUndefined();
    await expect(prisma.user.count()).resolves.toBe(0);
  });

  it("Two users with the same password have differend hashes in the db", async () => {
	const password = "correct horse battery";
	const user1 = {
		username: "new_player",
		email: "new.player@example.com",
		password: password
	}
	const user2 = {
		username: "another_player",
		email: "another.player@example.com",
		password: password
	}

	await register(user1).expect(201);
	await register(user2).expect(201);
	expect(await prisma.user.count(), "Wrong amount of users in db").toBe(2);

	const users = await prisma.user.findMany({
		select: {id: true, passwordHash: true},
		where: {seedLogin: null}
	});
	expect(new Set(users).size, "Wrong amount of users retreived from db").toBe(2);
	for(const user of users) {
		if (user.passwordHash == null) {
			throw new Error("Invalid password hash (null) in testing db!")
		}
		expect(await bcrypt.compare(password, user.passwordHash), "Hashed password mismatch").toBe(true);
	}
	expect(users[0].passwordHash, "Users with identical passwords must not have identical hash").not.toBe(users[1].passwordHash);
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(async () => {
    await register().expect(201);
  });

  it("logs in with the right password, whatever the email's case or surrounding spaces", async () => {
    const res = await http()
      .post("/api/auth/login")
      .send({ email: " NEW.Player@example.com ", password: PLAYER.password })
      .expect(200);

    expect(res.body).toEqual({
      id: expect.any(String),
      username: PLAYER.username,
      email: PLAYER.email,
    });
    expect(sessionCookie(res)).toContain("HttpOnly");
  });

  it("gives the same 401 for a wrong password and an unknown email", async () => {
    const wrongPassword = await http()
      .post("/api/auth/login")
      .send({ email: PLAYER.email, password: "wrong password" })
      .expect(401);
    const unknownEmail = await http()
      .post("/api/auth/login")
      .send({ email: "nobody@example.com", password: PLAYER.password })
      .expect(401);

    expect(wrongPassword.body).toEqual(unknownEmail.body);
    expect(wrongPassword.headers["set-cookie"]).toBeUndefined();
    expect(unknownEmail.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects a malformed body with 400", async () => {
    await http().post("/api/auth/login").send({ email: PLAYER.email }).expect(400);
  });
});

describe("GET /api/auth/session", () => {
  it("treats a first visit as signed out without a failed request", async () => {
    await http().get("/api/auth/session").expect(204);
  });

  it("restores the signed-in user without caching the response", async () => {
    const registered = await register().expect(201);
    await http()
      .get("/api/auth/session")
      .set("Cookie", cookieHeader(registered))
      .expect("Cache-Control", "no-store")
      .expect(200, registered.body);
  });

  it("treats an invalid session as signed out", async () => {
    await http()
      .get("/api/auth/session")
      .set("Cookie", `${AUTH_COOKIE}=invalid`)
      .expect(204);
  });

  it("treats a deleted account as signed out", async () => {
    const registered = await register().expect(201);
    await prisma.user.delete({ where: { id: (registered.body as AuthUser).id } });
    await http()
      .get("/api/auth/session")
      .set("Cookie", cookieHeader(registered))
      .expect(204);
  });
});

describe("GET /api/auth/me (JwtAuthGuard)", () => {
  it("returns the logged-in user", async () => {
    const registered = await register().expect(201);

    const res = await http()
      .get("/api/auth/me")
      .set("Cookie", cookieHeader(registered))
      .expect(200);

    expect(res.body).toEqual(registered.body);
  });

  it("answers 401 without a session cookie", async () => {
    await http().get("/api/auth/me").expect(401);
  });

  it("answers 401 to a tampered token", async () => {
    const registered = await register().expect(201);

    await http()
      .get("/api/auth/me")
      .set("Cookie", `${cookieHeader(registered)}x`)
      .expect(401);
  });

  it("answers 401 when the user behind a valid token no longer exists", async () => {
    const registered = await register().expect(201);
    await prisma.user.delete({ where: { id: (registered.body as AuthUser).id } });

    await http()
      .get("/api/auth/me")
      .set("Cookie", cookieHeader(registered))
      .expect(401);
  });
});

describe("POST /api/auth/logout", () => {
  it("clears the session cookie with the same attributes it was set with", async () => {
    const res = await http().post("/api/auth/logout").expect(204);

    const cookie = sessionCookie(res);
    expect(cookie).toMatch(new RegExp(`^${AUTH_COOKIE}=;`));
    expect(cookie).toContain("Expires=Thu, 01 Jan 1970 00:00:00 GMT");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("Path=/");
  });
});

describe("Socket.IO handshake with the login cookie", () => {
  let url: string;
  const sockets: TestPlayer[] = [];

  // Socket.IO needs a real port; supertest above runs without one
  beforeAll(async () => {
    url = await listen(app);
  });

  afterEach(() => {
    for (const socket of sockets.splice(0)) {
      socket.disconnect();
    }
  });

  it("connects with the cookie from register and seats the player under their own user id", async () => {
    const registered = await register().expect(201);
    const user = registered.body as AuthUser;

    const player = await TestPlayer.connect(url, cookieHeader(registered));
    sockets.push(player);
    const update = await player.send<LobbyRoomUpdatedPayload>(
      "lobby:create_room",
      { roomId: "room-1" },
      "lobby:room_updated",
    );

    expect(update.players).toEqual([user.id]);
  });
});
