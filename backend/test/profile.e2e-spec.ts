import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { PASSWORD, type Player, profileHarness } from "./profile-helpers";

let app: INestApplication;
let prisma: PrismaService;

const { http, signUp } = profileHarness(() => app);

function updateProfile(player: Player, body: object) {
	return http().patch("/api/users/me").set("Cookie", player.cookie).send(body);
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

describe("PATCH /api/users/me", () => {
	it("needs a session", async () => {
		await http().patch("/api/users/me").send({ username: "newname" }).expect(401);
	});

	it("changes the username and leaves the email alone", async () => {
		const alice = await signUp("alice");

		const res = await updateProfile(alice, { username: "alice_2" }).expect(200);

		expect(res.body).toEqual({ id: alice.id, username: "alice_2", email: "alice@example.com" });
		const me = await http().get("/api/auth/me").set("Cookie", alice.cookie).expect(200);
		expect(me.body).toEqual(res.body);
	});

	it.each([undefined, "wrong password"])("rejects an email change with password %s", async (currentPassword) => {
		const alice = await signUp("alice");
		await updateProfile(alice, { username: "changed", email: "new@example.com", currentPassword }).expect(400);
		const me = await http().get("/api/auth/me").set("Cookie", alice.cookie).expect(200);
		expect(me.body).toMatchObject({ username: "alice", email: "alice@example.com" });
	});

	it("changes the email the user logs in with", async () => {
		const alice = await signUp("alice");

		await updateProfile(alice, { email: "new@example.com", currentPassword: PASSWORD }).expect(200);

		await http().post("/api/auth/login").send({ email: "new@example.com", password: PASSWORD }).expect(200);
		await http().post("/api/auth/login").send({ email: "alice@example.com", password: PASSWORD }).expect(401);
	});

	it("normalises both fields as registration does", async () => {
		const alice = await signUp("alice");

		const res = await updateProfile(alice, { username: " Alice_2 ", email: "New@Example.com", currentPassword: PASSWORD }).expect(200);

		expect(res.body).toMatchObject({ username: "alice_2", email: "new@example.com" });
	});

	it("accepts the user's own current values", async () => {
		const alice = await signUp("alice");

		await updateProfile(alice, { username: "alice", email: "alice@example.com" }).expect(200);
	});

	it.each([
		["username", { username: "BOB" }],
		["email", { email: "Bob@example.com", currentPassword: PASSWORD }],
		["email next to a free username", { username: "alice_2", email: "bob@example.com", currentPassword: PASSWORD }],
	])("answers 409 for a taken %s and changes nothing", async (_label, body) => {
		const alice = await signUp("alice");
		await signUp("bob");

		await updateProfile(alice, body).expect(409);

		const me = await http().get("/api/auth/me").set("Cookie", alice.cookie).expect(200);
		expect(me.body).toEqual({ id: alice.id, username: "alice", email: "alice@example.com" });
	});

	it.each([
		["a short username", { username: "ab" }],
		["a username with spaces inside", { username: "al ice" }],
		["an invalid email", { email: "alice" }],
		["a null username", { username: null }],
		["no field at all", {}],
		["only fields that can't be changed", { id: "x", passwordHash: "x", avatarUrl: "https://example.com/x.png" }],
	])("answers 400 for %s", async (_label, body) => {
		const alice = await signUp("alice");

		await updateProfile(alice, body).expect(400);
	});

	it("ignores fields that can't be changed next to one that can", async () => {
		const alice = await signUp("alice");

		await updateProfile(alice, { username: "alice_2", avatarUrl: "https://example.com/x.png" }).expect(200);

		const stored = await prisma.user.findUniqueOrThrow({ where: { id: alice.id } });
		expect(stored.avatarUrl).toBeNull();
	});

	it("answers 401 when the session's user no longer exists", async () => {
		const alice = await signUp("alice");
		await resetDatabase(app);

		await updateProfile(alice, { username: "alice_2" }).expect(401);
	});
});
