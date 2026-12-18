import { cookieHeader } from "./session-cookie";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import {
	userIdSchema, UserId,
	avatarUrlSchema, AvatarUrl,
	minimalUserSchema,
	publicUserSchema, 
} from "@pointblank/shared"

let app: INestApplication;
let prisma: PrismaService;

const USER = {
  username: "TheLash",
  email: "the.lash@example.com",
  password: "correct horse battery staple",
};

function register(body: object = USER) {
  return http().post("/api/auth/register").send(body);
}

function http() {
  return request(app.getHttpServer());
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

describe("Verify users api types", () => {
	it("Verify UserId type", async () => {
		const id: string = "00000000-0000-0000-0000-000000000000";

		expect(() => userIdSchema.parse(id)).not.toThrow();
		expect(() => userIdSchema.parse("Jacob Lash")).toThrow();
		expect(() => userIdSchema.parse("")).toThrow();
		expect(() => userIdSchema.parse(null)).toThrow();
		expect(() => userIdSchema.parse(undefined)).toThrow();
	});
	it("Verify AvatarUrl type", async () => {
		const url: string = "https://cdn.deadlock.wiki/thumb/Lash_Render.png/1200px-Lash_Render.png";

		expect(() => avatarUrlSchema.parse(url)).not.toThrow();
		//expect(() => avatarUrlSchema.parse("")).toThrow();
		expect(() => avatarUrlSchema.parse(null)).not.toThrow();
		expect(() => avatarUrlSchema.parse(undefined)).toThrow();

		expect(() => avatarUrlSchema.parse("https://localhost")).not.toThrow();
		//expect(() => avatarUrlSchema.parse("http://localhost")).toThrow();
		//expect(() => avatarUrlSchema.parse("totally real url (source: trust me bro)")).toThrow();
	});
	it("Verify MinimalUser type", async () => {
		const userId: UserId = "00000000-0000-0000-0000-000000000000";

		expect(() => minimalUserSchema.parse({id: userId, username: "The Lash"})).not.toThrow();
		expect(() => minimalUserSchema.parse({id: userId})).toThrow();
		expect(() => minimalUserSchema.parse({username: "The Lash"})).toThrow();
		expect(() => minimalUserSchema.parse({})).toThrow();

		expect(() => minimalUserSchema.parse({id: 69, username: "The Lash"})).toThrow();
		expect(() => minimalUserSchema.parse({id: userId, username: 2147483647})).toThrow();
	});
	it("Verify PublicUser type", async () => {
		const userId: UserId = "00000000-0000-0000-0000-000000000000";
		const avatarUrl: AvatarUrl = "https://cdn.deadlock.wiki/thumb/Lash_Render.png/1200px-Lash_Render.png";
		const presence = { status: "OFFLINE", lastOnline: null } as const;

		expect(() => publicUserSchema.parse({id: userId, username: "The Lash", avatarUrl: avatarUrl, presence})).not.toThrow();
		expect(() => publicUserSchema.parse({id: userId, username: "The Lash", presence})).toThrow();
		expect(() => publicUserSchema.parse({id: userId, avatarUrl: avatarUrl, presence})).toThrow();
		expect(() => publicUserSchema.parse({username: "The Lash", avatarUrl: avatarUrl, presence})).toThrow();
		expect(() => publicUserSchema.parse({id: userId})).toThrow();
		expect(() => publicUserSchema.parse({username: "The Lash"})).toThrow();
		expect(() => publicUserSchema.parse({avatarUrl: avatarUrl})).toThrow();
		expect(() => publicUserSchema.parse({})).toThrow();
		
		expect(() => publicUserSchema.parse({id: 69, username: "The Lash", avatarUrl: avatarUrl, presence})).toThrow();
		expect(() => publicUserSchema.parse({id: userId, username: 2147483647, avatarUrl: avatarUrl, presence})).toThrow();
		expect(() => publicUserSchema.parse({id: userId, username: "The Lash", avatarUrl: 420, presence})).toThrow();
		expect(() => publicUserSchema.parse({id: userId, username: "The Lash", avatarUrl: null, presence})).not.toThrow();
	});
});

describe("GET /api/users", () => {
	it("Searches for a user in the API", async () => {
		//auth verification
		await http().get("/api/users").send().expect(401);
		const registered = await register().expect(201);

		
		//gather real user data
		const userdata = await prisma.user.findMany({
			select: { id: true, username: true },
			where: {username: USER.username.toLowerCase()},
			orderBy: { username: "asc" }
		});
		expect(userdata).not.toBe(null);

		if (userdata == null) {
			throw new Error("Got NULL userdata, cannot continue test.")
		}

		//Send malformatted queries to API
		await http().get("/api/users")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);
		await http().get("/api/users?target=h")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);

		//query API for user data
		const query = await http().get("/api/users?search="+USER.username)
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(200);
		const data = query.body;
		expect(data).toEqual(userdata)

		//multiple users
		const bigUserdata = await prisma.user.findMany({
			select: {id: true, username: true},
			where: {username: {contains: "h"}},
			orderBy: {username: "asc"}
		});
		expect(bigUserdata).not.toBe(null);

		const bigQuery = await http().get("/api/users?search=h")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(200);
		const bigData = bigQuery.body;
		expect(bigData).toEqual(bigUserdata);
	});
});

describe("GET /api/users/:handle", () => {
	it("Queries a known user id", async () => {
		//auth verification
		await http().get("/api/users/JacobLash").send().expect(401);
		const registered = await register().expect(201);

		//get a real user id
		const userdata = await prisma.user.findFirst({
			select: { id: true, username: true, avatarUrl: true }
		});
		expect(userdata).not.toBe(null);

		if (userdata == null) {
			throw new Error("Got NULL userdata, cannot continue test.")
		}

		//query that id on the API
		const query = await http().get("/api/users/" + userdata.id)
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(200);
		expect(query.body).toEqual({
			...userdata,
			presence: { status: "OFFLINE", lastOnline: null },
		});
	});
	it("Queries a username, in any casing", async () => {
		const registered = await register().expect(201);
		const expected = await http().get("/api/users/" + registered.body.id)
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(200);

		for (const username of ["thelash", "TheLash"]) {
			const query = await http().get("/api/users/" + username)
				.set("Cookie", cookieHeader(registered))
				.send()
				.expect(200);
			expect(query.body).toEqual(expected.body);
		}
	});
	it("Queries an unknown username", async () => {
		const registered = await register().expect(201);

		await http().get("/api/users/JacobLash")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(404);
	});
	it("Finds a renamed user by the new username and the id, not the old username", async () => {
		const registered = await register().expect(201);
		const id: string = registered.body.id;
		await prisma.user.update({ where: { id }, data: { username: "new_lash" } });

		const statuses: number[] = [];
		for (const handle of ["new_lash", id, "thelash"]) {
			const query = await http().get("/api/users/" + handle)
				.set("Cookie", cookieHeader(registered))
				.send();
			statuses.push(query.status);
		}
		expect(statuses).toEqual([200, 200, 404]);
	});
	it("Queries a malformatted user id", async () => {
		//auth verification
		await http().get("/api/users/Jacob-Lash").send().expect(401);
		const registered = await register().expect(201);

		await http().get("/api/users/Jacob-Lash")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);
	});
	it("Queries a user id that isn't an RFC 9562 uuid", async () => {
		const registered = await register().expect(201);

		// UUID-shaped, but the variant digit is 7: rejected before the lookup, so 400 and not 404
		await http().get("/api/users/00000000-0000-4000-7000-000000000001")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);
	});
	it("Queries an unknown user id", async () => {
		//auth verification
		await http().get("/api/users/00000000-0000-0000-0000-000000000000").send().expect(401);
		const registered = await register().expect(201);

		await http().get("/api/users/00000000-0000-0000-0000-000000000000")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(404);
	});
});

//---------- regression tests: search input ----------
// The search test above only sends well-formed, correctly cased input. These send
// what a browser or a user can also send: a repeated key, an empty string, other casing.

describe("GET /api/users search input", () => {
	it("rejects a repeated search key with 400", async () => {
		const registered = await register().expect(201);

		// Express parses a repeated key into an array, which Prisma rejects
		await http().get("/api/users?search=a&search=b")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);
	});

	it("rejects an empty search with 400", async () => {
		const registered = await register().expect(201);

		// an empty string would match every username
		await http().get("/api/users?search=")
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(400);
	});

	it("matches usernames case-insensitively", async () => {
		const registered = await register().expect(201);
		const stored = await prisma.user.findMany({
			select: { id: true, username: true },
		});
		expect(stored).toHaveLength(1);

		const res = await http().get("/api/users?search=" + stored[0].username.toUpperCase())
			.set("Cookie", cookieHeader(registered))
			.send()
			.expect(200);
		expect(res.body, `search for "${stored[0].username.toUpperCase()}"`).toEqual(stored);
	});
});
