import { createHash } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { PUBLIC_API_REQUESTS_PER_MINUTE } from "../src/public-api/public-api.module";
import { createTestApp, resetDatabase } from "./app";
import { PASSWORD, profileHarness } from "./profile-helpers";

const keys = "/api/users/me/api-keys";
const v1 = "/api/public/v1";
let app: INestApplication;
let prisma: PrismaService;
const { http, signUp: player } = profileHarness(() => app);

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
});
beforeEach(() => resetDatabase(app));
afterAll(() => app.close());

async function issue(cookie: string): Promise<string> {
  const res = await http().post(keys).set("Cookie", cookie)
    .expect(201).expect("Cache-Control", "no-store");
  expect(res.body).toEqual({ key: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
  return res.body.key;
}

it("returns only the creation time of the session owner's active key", async () => {
  const alice = await player("alice");
  const bob = await player("bob");
  const status = (cookie: string) => http().get(keys).set("Cookie", cookie)
    .expect("Cache-Control", "no-store");

  await http().get(keys).expect(401);
  await status(alice.cookie).expect(200, { createdAt: null });
  const key = await issue(alice.cookie);
  await http().get(keys).set("X-API-Key", key).expect(401);
  await status(bob.cookie).expect(200, { createdAt: null });
  const row = await prisma.apiKey.findUniqueOrThrow({ where: { userId: alice.id } });
  await status(alice.cookie).expect(200, { createdAt: row.createdAt.toISOString() });
  await http().delete(keys).set("Cookie", alice.cookie).expect(204);
  await status(alice.cookie).expect(200, { createdAt: null });
});

it("requires a session to manage only its owner's key and stores only the digest", async () => {
  await http().post(keys).expect(401);
  await http().delete(keys).expect(401);
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  await issue(b.cookie);
  await http().post(keys).set("X-API-Key", key).expect(401);
  await http().delete(keys).set("X-API-Key", key).expect(401);
  const row = (userId: string) => prisma.apiKey.findUniqueOrThrow({ where: { userId } });
  expect((await row(a.id)).keyHash).toBe(createHash("sha256").update(key).digest("hex"));
  await http().delete(keys).set("Cookie", a.cookie).expect(204);
  const revoked = (await row(a.id)).revokedAt;
  expect(revoked).toBeInstanceOf(Date);
  await http().delete(keys).set("Cookie", a.cookie).expect(204);
  expect((await row(a.id)).revokedAt).toEqual(revoked);
  expect((await row(b.id)).revokedAt).toBeNull();
  await prisma.user.delete({ where: { id: a.id } });
  expect(await prisma.apiKey.count({ where: { userId: a.id } })).toBe(0);
  await http().post(keys).set("Cookie", a.cookie).expect(401);
});

it("keeps exactly one key when two first issuances race", async () => {
  const a = await player("alice");
  const issued = await Promise.all([issue(a.cookie), issue(a.cookie)]);
  expect(issued[0]).not.toBe(issued[1]);
  const rows = await prisma.apiKey.findMany();
  expect(rows).toHaveLength(1);
  expect(issued.map(key => createHash("sha256").update(key).digest("hex"))).toContain(rows[0].keyHash);
  const responses = await Promise.all(issued.map(key => profile(a.id, key)));
  expect(responses.map(res => res.status).sort()).toEqual([200, 401]);
});

function createOnly(cookie?: string) {
  const req = http().post(keys + "?create=only");
  return cookie === undefined ? req : req.set("Cookie", cookie);
}

it("creates a key with create=only but never replaces an active one", async () => {
  await createOnly().expect(401);
  const a = await player("alice");
  // Two tabs that both show Create key: only one of them gets a key.
  const tabs = await Promise.all([createOnly(a.cookie), createOnly(a.cookie)]);
  expect(tabs.map(res => res.status).sort()).toEqual([201, 409]);
  const [created] = tabs.filter(res => res.status === 201);
  expect(created.headers["cache-control"]).toBe("no-store");
  const key: string = created.body.key;
  await profile(a.id, key).expect(200);
  await createOnly(a.cookie).expect(409);
  await profile(a.id, key).expect(200);
  await http().post(keys + "?create=always").set("Cookie", a.cookie).expect(400);

  await http().delete(keys).set("Cookie", a.cookie).expect(204);
  const recreated: string = (await createOnly(a.cookie).expect(201)).body.key;
  expect(await prisma.apiKey.count()).toBe(1);
  await profile(a.id, recreated).expect(200);

  // A plain POST still rotates.
  const rotated = await issue(a.cookie);
  await profile(a.id, recreated).expect(401);
  await profile(a.id, rotated).expect(200);

  await prisma.user.delete({ where: { id: a.id } });
  await createOnly(a.cookie).expect(401);
});

function profile(id: string, key: string) {
  return http().get(v1 + "/users/" + id).set("X-API-Key", key);
}

it("returns a public profile only for the current key, regardless of cookies", async () => {
  const a = await player("alice");
  const first = await issue(a.cookie);
  const key = await issue(a.cookie);
  await profile(a.id, key).expect(200, { id: a.id, username: "alice", avatarUrl: null });
  await profile("invalid", key).expect(400);
  await profile("00000000-0000-0000-0000-000000000000", key).expect(404);
  for (const invalid of ["", "invalid", "x".repeat(43), first, key + "," + key]) {
    await profile(a.id, invalid).set("Cookie", a.cookie).expect(401);
  }
  await http().delete(keys).set("Cookie", a.cookie).expect(204);
  await profile(a.id, key).set("Cookie", a.cookie).expect(401);
  await profile(a.id, await issue(a.cookie)).expect(200);
});

it(`enforces ${PUBLIC_API_REQUESTS_PER_MINUTE} requests per minute across rotations without penalizing other players`, async () => {
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  for (let i = 0; i < PUBLIC_API_REQUESTS_PER_MINUTE; i++) await profile(a.id, key).expect(200);
  const res = await profile(a.id, key).expect(429);
  expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  await profile(a.id, await issue(a.cookie)).expect(429);
  await profile(a.id, key).expect(401);
  await profile(a.id, await issue(b.cookie)).expect(200);
});

it("renames only the key owner, rejects extra fields and maps username conflicts", async () => {
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  const rename = (body: object) => http().put(v1 + "/users/me")
    .set("X-API-Key", key).set("Cookie", b.cookie).send(body);
  await rename({ username: " New_Name " }).expect(200, { id: a.id, username: "new_name" });
  await rename({ username: "new_name" }).expect(200);
  await rename({ username: "BOB" }).expect(409);
  for (const body of [
    {}, { username: "!" }, { username: "other", email: "other@example.com" },
    { username: "other", currentPassword: PASSWORD }, { username: "other", userId: b.id },
  ]) await rename(body).expect(400);
  await http().get("/api/auth/me").set("Cookie", a.cookie)
    .expect(200, { id: a.id, username: "new_name", email: "alice@example.com" });
  await http().get("/api/auth/me").set("Cookie", b.cookie)
    .expect(200, { id: b.id, username: "bob", email: "bob@example.com" });
});

const friends = v1 + "/friends";
const empty = { friends: [], incoming: [], outgoing: [], blocked: [] };

it("shares friendship state with session routes, using only the key to choose the actor", async () => {
  const a = await player("alice");
  const b = await player("bob");
  const alice = { id: a.id, username: "alice", avatarUrl: null };
  const bob = { id: b.id, username: "bob", avatarUrl: null };
  const headers = { "X-API-Key": await issue(a.cookie), Cookie: b.cookie };
  const other = { "X-API-Key": await issue(b.cookie) };
  const target = friends + "/" + b.id;
  const reverse = "/api/friends/" + a.id;
  await http().post(target).set(headers).expect(201);
  await http().post(target).set(headers).expect(409);
  await http().get(friends).set(headers).expect(200, { ...empty, outgoing: [bob] });
  await http().get(friends).set(other).expect(200, { ...empty, incoming: [alice] });
  await http().post(reverse).set("Cookie", b.cookie).expect(201);
  await http().get(friends).set(headers).expect(200, { ...empty, friends: [bob] });
  await http().post(target).set(headers).expect(409);
  await http().delete(target).set(headers).expect(204);
  await http().delete(target).set(headers).expect(404);

  await http().post(reverse).set("Cookie", b.cookie).expect(201);
  await http().post(target).set(headers).expect(201);
  await http().get(friends).set(other).expect(200, { ...empty, friends: [alice] });
  await http().delete(reverse).set("Cookie", b.cookie).expect(200);
  await http().post(target).set(headers).expect(201);
  await http().delete(target).set(headers).expect(204);
  await http().get(friends).set(headers).expect(200, empty);
});

it("makes players friends once when a key request and a session request cross", async () => {
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  await Promise.all([
    http().post(friends + "/" + b.id).set("X-API-Key", key).expect(201),
    http().post("/api/friends/" + a.id).set("Cookie", b.cookie).expect(201),
  ]);
  await http().get(friends).set("X-API-Key", key).expect(200, {
    ...empty, friends: [{ id: b.id, username: "bob", avatarUrl: null }],
  });
});

it("rejects invalid targets and preserves blocks in either direction", async () => {
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  const other = await issue(b.cookie);
  await http().post("/api/friends/" + b.id + "/block").set("Cookie", a.cookie).expect(201);
  for (const method of ["post", "delete"] as const) {
    const act = (id: string, token: string) => http()[method](friends + "/" + id).set("X-API-Key", token);
    await act("invalid", key).expect(400);
    await act(a.id, key).expect(400);
    await act("00000000-0000-0000-0000-000000000000", key).expect(404);
    await act(b.id, key).expect(404);
    await act(a.id, other).expect(404);
  }
  await http().get(friends).set("X-API-Key", key).expect(200, {
    ...empty, blocked: [{ id: b.id, username: "bob", avatarUrl: null }],
  });
  await http().get(friends).set("X-API-Key", other).expect(200, empty);
});

it("shares the quota across reads and writes and blocks before mutation", async () => {
  const a = await player("alice");
  const b = await player("bob");
  const key = await issue(a.cookie);
  for (let i = 0; i < 30; i++) {
    await profile(a.id, key).expect(200);
    await http().get(friends).set("X-API-Key", key).expect(200);
  }
  const res = await http().post(friends + "/" + b.id).set("X-API-Key", key).expect(429);
  expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  expect(await prisma.friendship.count()).toBe(0);
  await http().get("/api/friends").set("Cookie", a.cookie).expect(200, empty);
});

const operations = [
  ["get", "/users/{id}"], ["put", "/users/me"], ["get", "/friends"],
  ["post", "/friends/{id}"], ["delete", "/friends/{id}"],
] as const;

it("rejects missing and revoked keys on every v1 operation even with a session", async () => {
  const a = await player("alice");
  const key = await issue(a.cookie);
  await http().delete(keys).set("Cookie", a.cookie).expect(204);
  for (const [method, path] of operations) {
    const route = () => http()[method](v1 + path.replace("{id}", a.id)).set("Cookie", a.cookie);
    await route().expect(401);
    await route().set("X-API-Key", key).expect(401);
  }
});

it("documents exactly the five guarded operations and the username body", async () => {
  await http().get("/api/public/docs").expect(200).expect("Content-Type", /html/);
  const { body } = await http().get("/api/public/docs-json").expect(200);
  expect(body.components.securitySchemes.apiKey).toMatchObject({
    type: "apiKey", in: "header", name: "X-API-Key",
  });
  const actual = Object.keys(body.paths).flatMap(path =>
    Object.keys(body.paths[path]).map(method => method + " " + path));
  expect(actual.sort()).toEqual(operations.map(([method, path]) => method + " " + v1 + path).sort());
  for (const [method, path] of operations) {
    const op = body.paths[v1 + path][method];
    expect(op.security).toEqual([{ apiKey: [] }]);
    expect(op.responses[401]).toBeDefined();
    expect(op.responses[429].headers["Retry-After"]).toBeDefined();
  }
  const put = body.paths[v1 + "/users/me"].put;
  expect(put.requestBody.content["application/json"].schema.required).toEqual(["username"]);
});
