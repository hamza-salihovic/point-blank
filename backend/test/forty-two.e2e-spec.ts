import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { FortyTwoService, FLOW_TTL } from "../src/auth/forty-two.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { cookieHeader } from "./session-cookie";

const origin = "https://localhost";
const base = "/api/auth/42/";
const local = { username: "local", email: "local@example.com", password: "my password" };
const identity = { id: 123, login: "A-Player", email: "New@example.com" };
let app: INestApplication;
let db: PrismaService;
const provider = vi.fn<typeof fetch>();
const http = () => request(app.getHttpServer());
const post = (path: string) => http().post(base + path).set("Origin", origin);

beforeAll(async () => {
  const mock = Object.assign(new FortyTwoService(), { origin, clientId: "test-id",
    callback: origin + base + "callback", secret: "test-secret" });
  app = await createTestApp(builder => builder.overrideProvider(FortyTwoService).useValue(mock));
  db = app.get(PrismaService);
  vi.stubGlobal("fetch", provider);
});

beforeEach(async () => {
  await resetDatabase(app);
  provider.mockReset().mockImplementation(async url => String(url).endsWith("/token")
    ? Response.json({ access_token: "test-token" }) : Response.json(identity));
});

afterAll(async () => {
  vi.unstubAllGlobals();
  await app.close();
});

function flowCookie(res: request.Response) {
  const values = res.headers["set-cookie"] as unknown as string[];
  return values.at(-1)!.split(";")[0];
}

async function start(kind: string, session = "") {
  const res = await post(kind === "link" ? "link" : "start").set("Cookie", session)
    .send({ kind, password: local.password }).expect(201);
  expect(JSON.stringify(res.body)).not.toContain("test-secret");
  const url = new URL(res.body.url);
  expect(url.origin).toBe("https://api.intra.42.fr");
  expect(url.searchParams.get("redirect_uri")).toBe(origin + base + "callback");
  const path = base + "callback?code=example&state=" + url.searchParams.get("state");
  return (cookie = session) => http().get(path).set("Cookie", [flowCookie(res), cookie].filter(Boolean).join("; "));
}

it("waits for a username, allows retry, issues the usual session and logs in by ID", async () => {
  await http().post("/api/auth/register").send(local).expect(201);
  const callback = await start("register");
  const res = await callback().expect(302).expect("Location", "/register/42");
  expect(provider.mock.calls[0][1]?.redirect).toBe("error");
  expect(provider.mock.calls[1][1]?.headers).toEqual({ Authorization: "Bearer test-token" });
  await callback().expect("Location", "/login?oauth=expired");
  expect(await db.user.count()).toBe(1);
  const cookie = flowCookie(res);
  const pending = await http().get(base + "pending").set("Cookie", cookie).expect(200);
  expect(pending.body.username).toBe("a_player");
  const { formId } = pending.body;
  await post("finish").set("Cookie", cookie).send({ username: "custom", formId: "stale" }).expect(401);
  const retry = await post("finish").set("Cookie", cookie).send({ username: "local", formId }).expect(409);
  const finish = () => post("finish").set("Cookie", flowCookie(retry)).send({ username: "custom", formId, email: local.email });
  const done = await finish().expect(201);
  await finish().expect(401);
  expect(done.body).toEqual({ id: expect.any(String), username: "custom", email: "new@example.com" });
  await http().get("/api/auth/session").set("Cookie", cookieHeader(done)).expect(done.body);
  await http().post("/api/auth/login").send({ email: done.body.email, password: "no-such-user" }).expect(401);
  await http().patch("/api/users/me").set("Cookie", cookieHeader(done))
    .send({ email: "other@example.com", currentPassword: "no-such-user" }).expect(400);
  const login = await (await start("login"))().expect("Location", "/lobby");
  await http().get("/api/auth/session").set("Cookie", cookieHeader(login)).expect(done.body);
  await (await start("register"))().expect("Location", "/register?oauth=exists");
});

it("never logs in or links by email, requires both proofs and keeps password login", async () => {
  const account = { ...local, email: identity.email.toLowerCase() };
  const cookie = cookieHeader(await http().post("/api/auth/register").send(account));
  await (await start("login"))().expect("Location", "/login?oauth=unknown");
  await (await start("register"))().expect("Location", "/register?oauth=exists");
  await post("link").send({ password: local.password }).expect(401);
  await post("link").set("Cookie", cookie).send({ password: "wrong" }).expect(401);
  await (await start("link", cookie))("").expect("Location", "/login?oauth=expired");
  await (await start("link", cookie))().query({ error: "access_denied" }).expect("Location", "/profile/local?oauth=failed");
  const one = await start("link", cookie);
  const two = await start("link", cookie);
  const results = await Promise.all([one(), two()]);
  expect(results.filter(r => r.headers.location.endsWith("=linked"))).toHaveLength(1);
  expect((await db.user.findFirstOrThrow()).fortyTwoId).toBe("123");
  await http().post("/api/auth/login").send(account).expect(200);
});

it("rejects foreign starts, missing browser proof, expired state and provider failures", async () => {
  await post("start").set("Origin", "https://wrong.example").send({ kind: "login" }).expect(403);
  const callback = await start("login");
  await callback().set("Cookie", "").expect("Location", "/login?oauth=expired");
  await callback().query({ state: "wrong" }).expect("Location", "/login?oauth=expired");
  expect(provider).not.toHaveBeenCalled();
  await callback().expect("Location", "/login?oauth=unknown");
  provider.mockClear();
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  try {
    const expired = await start("login");
    vi.advanceTimersByTime(FLOW_TTL + 1);
    await expired().expect("Location", "/login?oauth=expired");
  } finally { vi.useRealTimers(); }
  expect(provider).not.toHaveBeenCalled();
  provider.mockRejectedValueOnce(new Error("test-secret"));
  await (await start("login"))().expect("Location", "/login?oauth=failed");
  expect(await db.user.count()).toBe(0);
});
