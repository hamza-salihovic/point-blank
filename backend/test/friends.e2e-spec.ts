import { Inject, Injectable, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import request from "supertest";
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
} from "vitest";
import { AUTH_COOKIE } from "../src/auth/auth-cookie";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import {
	friendDataSchema, FriendData,
	PublicUser, UserId
} from "@pointblank/shared"
import { FriendshipStatus } from "../src/generated/prisma/enums";
import { FriendsModule } from "../src/friends/friends.module";
import { FriendsService } from "../src/friends/friends.service";

let app: INestApplication;
let prisma: PrismaService;

const USER1 = {
	username: "thelash",
	email: "the.lash@example.com",
	password: "correct horse battery staple",
};

const USER2 = {
	username: "deadmandanny",
	email: "danny@fairfax.com",
	password: "Maximilian Fairfax is a visionary!"
};

function register(body: object) {
	return http().post("/api/auth/register").send(body);
}

// The raw Set-Cookie line for the session cookie
function sessionCookie(res: request.Response): string {
	const header = res.headers["set-cookie"] as string | string[] | undefined;
	const cookies = Array.isArray(header) ? header : header ? [header] : [];
	const cookie = cookies.find((c) => c.startsWith(`${AUTH_COOKIE}=`));
	if (!cookie) {
	throw new Error(`Response did not set ${AUTH_COOKIE}`);
	}
	return cookie;
}

// "name=value" to send back, as a browser would
function cookieHeader(res: request.Response): string {
	return sessionCookie(res).split(";")[0];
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

describe("Friends API types", () => {
	it("Verify friend data capsule type", async () => {
		const data: FriendData = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: []
		};

		expect(() => friendDataSchema.parse(data)).not.toThrow();
		expect(() => friendDataSchema.parse({friends: 69, incoming: [], outgoing: [], blocked: []})).toThrow();
		expect(() => friendDataSchema.parse({friends: [], incoming: 2147483647, outgoing: [], blocked: []})).toThrow();
		expect(() => friendDataSchema.parse({friends: [], incoming: [], outgoing: 420, blocked: []})).toThrow();
		expect(() => friendDataSchema.parse({friends: [], incoming: [], outgoing: [], blocked: 37})).toThrow();
	});
	it("Verify friend data internal types", async () => {
		const data = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: []
		};
		const data1 = {
			friends: [69],
			incoming: [],
			outgoing: [],
			blocked: []
		};
		const data2 = {
			friends: [],
			incoming: [2147483647],
			outgoing: [],
			blocked: []
		};
		const data3 = {
			friends: [],
			incoming: [],
			outgoing: [420],
			blocked: []
		};
		const data4 = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: [37]
		};

		expect(() => friendDataSchema.parse(data)).not.toThrow();
		expect(() => friendDataSchema.parse(data1)).toThrow();
		expect(() => friendDataSchema.parse(data2)).toThrow();
		expect(() => friendDataSchema.parse(data3)).toThrow();
		expect(() => friendDataSchema.parse(data4)).toThrow();

		const blankUser: PublicUser = {
			id: "00000000-0000-0000-0000-000000000000",
			username: "username",
			avatarUrl: null
		};

		const object = {
			friends: [blankUser],
			incoming: [blankUser],
			outgoing: [blankUser],
			blocked: [blankUser]
		};
		const object1 = {
			friends: [{}],
			incoming: [blankUser],
			outgoing: [blankUser],
			blocked: [blankUser]
		};
		const object2 = {
			friends: [blankUser],
			incoming: [{}],
			outgoing: [blankUser],
			blocked: [blankUser]
		};
		const object3 = {
			friends: [blankUser],
			incoming: [blankUser],
			outgoing: [{}],
			blocked: [blankUser]
		};
		const object4 = {
			friends: [blankUser],
			incoming: [blankUser],
			outgoing: [blankUser],
			blocked: [{}]
		};

		expect(() => friendDataSchema.parse(object)).not.toThrow()
		expect(() => friendDataSchema.parse(object1)).toThrow()
		expect(() => friendDataSchema.parse(object2)).toThrow()
		expect(() => friendDataSchema.parse(object3)).toThrow()
		expect(() => friendDataSchema.parse(object4)).toThrow()
	});
});
describe("Create and manage friendship", () => {
	it("Create friendship", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await register(USER1);
		await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//verify database
		const baselineQuery = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(baselineQuery).toBe(null);

		//malformatted request
		await http().post("/api/friends/JacobLash")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(404);

		//reject self-friending
		await http().post("/api/friends/" + user1_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify that request is in db
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
	});
	it("accept friendship (/friends/:id/accept)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await register(USER1);
		const user2 = await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
		
		//---------- accept friend request ----------

		//malformatted request
		await http().post("/api/friends/JacobLash/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(404);

		//no such request
		await http().post("/api/friends/" + user2_id + "/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user1_id + "/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});
	});
	it("accept friendship (reverse request)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await register(USER1);
		const user2 = await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
		
		//---------- accept friend request ----------

		//send reverse friend request
		await http().post("/api/friends/" + user1_id)
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});
	});
	it("delete friendship (requester)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await register(USER1);
		const user2 = await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});

		//---------- accept friend request ----------

		//accept request
		await http().post("/api/friends/" + user1_id + "/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});

		//---------- delete friendship ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(404);

		//no such request
		await http().delete("/api/friends/" + user1_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(200);

		//verify db status
		const deletedRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(deletedRequest).toBe(null);
	});
	it("delete friendship (target)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await register(USER1);
		const user2 = await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});

		//---------- accept friend request ----------

		//accept request
		await http().post("/api/friends/" + user1_id + "/accept")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});

		//---------- delete friendship ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/")
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(404);

		//no such request
		await http().delete("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user1_id)
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(200);

		//verify db status
		const deletedRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(deletedRequest).toBe(null);
	});
});
describe("Create and manage blocking relationships", () => {
	it("block a user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await register(USER1);
		await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//verify database
		const baselineQuery = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(baselineQuery).toBe(null);

		//malformatted request
		await http().post("/api/friends/JacobLash/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(404);

		//reject self-blocking
		await http().post("/api/friends/" + user1_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user2_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
	it("unblock a user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await register(USER1);
		await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- unblock user ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(204);

		//reject self-blocking
		await http().delete("/api/friends/" + user1_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user2_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(200);
		
		//verify db status
		const unblockRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(unblockRequest).toBe(null);
	});
	it("cannot friend blocked user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await register(USER1);
		await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- friend blocked user ----------

		//send request
		await http().post("/api/friends/" + user2_id)
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(404);
		
		//verify db status
		const friendRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(friendRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
	it("cannot friend user that blocked you", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await register(USER1);
		const user2 = await register(USER2);

		const user1_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER1.username}
		});
		const user2_id_request: {id: UserId} | null = await prisma.user.findFirst({
			select: { id: true},
			where: {username: USER2.username}
		});
		if (user1_id_request == null || user2_id_request == null) {
			throw new Error("Retrieved NULL user id(s), cannot continue test.")
		}
		const user1_id: UserId = user1_id_request.id;
		const user2_id: UserId = user2_id_request.id;

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2_id + "/block")
			.set("Cookie", cookieHeader(user1))
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- friend user that blocked me ----------

		//send request
		await http().post("/api/friends/" + user1_id)
			.set("Cookie", cookieHeader(user2))
			.send()
			.expect(404);
		
		//verify db status
		const friendRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1_id, targetId: user2_id}}
		});
		expect(friendRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
});

//---------- regression tests: cases the tests above miss ----------
// The tests above call each endpoint once, on a fresh pair of users. These cover what
// that misses: endpoints called in sequence and the rows they leave behind, the
// FriendsService that other modules (chat, game) will call, and unfriending a stranger.

type TestUser = { id: UserId, cookie: string };

async function signUp(username: string): Promise<TestUser> {
	const res = await register({
		username,
		email: `${username}@example.com`,
		password: "correct horse battery staple",
	}).expect(201);
	const user = await prisma.user.findUniqueOrThrow({ select: { id: true }, where: { username } });
	return { id: user.id, cookie: cookieHeader(res) };
}

// Every friendship row between two users, whichever direction it points
function rowsBetween(a: UserId, b: UserId) {
	return prisma.friendship.findMany({
		select: { requesterId: true, targetId: true, status: true },
		where: { OR: [{ requesterId: a, targetId: b }, { requesterId: b, targetId: a }] },
	});
}

async function friendData(user: TestUser): Promise<FriendData> {
	const res = await http().get("/api/friends").set("Cookie", user.cookie).expect(200);
	return friendDataSchema.parse(res.body);
}

const idsOf = (users: PublicUser[]): UserId[] => users.map((u) => u.id);

describe("Friends endpoints called in sequence", () => {
	it("a blocked user cannot turn the block into a friendship through /accept", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		// the only row between them is alice's block, which is not a pending request
		await http().post(`/api/friends/${alice.id}/accept`).set("Cookie", bob.cookie).expect(404);

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	it("blocking a user you sent a request to replaces the request", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);

		// the request already holds the {alice, bob} key, so a plain create would collide (P2002 -> 500)
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	it("blocking a friend who sent the request ends the friendship", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
		await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(201);

		// bob sent the request, so the friendship row is {bob, alice}. Alice's block goes
		// into {alice, bob}, a different row, and has to remove the friendship row itself.
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		expect(await rowsBetween(alice.id, bob.id), "rows between alice and bob").toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
		const aliceView = await friendData(alice);
		expect(idsOf(aliceView.friends), "alice's friends still list bob").not.toContain(bob.id);
		expect(idsOf(aliceView.blocked), "alice's blocked list").toEqual([bob.id]);
		expect(idsOf((await friendData(bob)).friends), "bob's friends still list alice").not.toContain(alice.id);
	});

	it("blocking a friend you sent the request to ends the friendship", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);
		await http().post(`/api/friends/${alice.id}/accept`).set("Cookie", bob.cookie).expect(201);

		// alice sent the request, so the friendship already holds the {alice, bob} key
		// and a plain create would collide (P2002 -> 500)
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		expect(await rowsBetween(alice.id, bob.id), "rows between alice and bob").toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
		const aliceView = await friendData(alice);
		expect(idsOf(aliceView.friends), "alice's friends still list bob").not.toContain(bob.id);
		expect(idsOf(aliceView.blocked), "alice's blocked list").toEqual([bob.id]);
		expect(idsOf((await friendData(bob)).friends), "bob's friends still list alice").not.toContain(alice.id);
	});

	it("requesting someone you blocked is refused, even if they had sent you a request", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		// if the block leaves bob's pending request behind, sendFriendRequest's loop accepts
		// that request whenever Postgres returns it before the block row
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(404);

		expect(await rowsBetween(alice.id, bob.id), "rows between alice and bob").toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	// The wiki defines blocked as "users that you have blocked". This checks that list
	// only; the blocked user can still find out in other ways (POST /friends/:id says so)
	it("the blocked list only holds users you blocked yourself", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		expect(idsOf((await friendData(alice)).blocked), "alice's blocked list").toEqual([bob.id]);
		expect((await friendData(bob)).blocked, "bob's blocked list holds alice, who blocked bob").toEqual([]);
	});
});

describe("FriendsService for other modules", () => {
	it("isBlockedBetween is false for strangers and true both ways after a block", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		const friends = app.get(FriendsService);

		expect(await friends.isBlockedBetween(alice.id, bob.id), "strangers, alice->bob").toBe(false);
		expect(await friends.isBlockedBetween(bob.id, alice.id), "strangers, bob->alice").toBe(false);

		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		expect(await friends.isBlockedBetween(alice.id, bob.id), "after alice blocks bob, alice->bob").toBe(true);
		expect(await friends.isBlockedBetween(bob.id, alice.id), "after alice blocks bob, bob->alice").toBe(true);
	});

	it("other modules can inject FriendsService", async () => {
		@Injectable()
		class ChatLikeConsumer {
			constructor(@Inject(FriendsService) readonly friends: FriendsService) {}
		}

		// Nest refuses to build this unless FriendsModule exports FriendsService
		const moduleRef = await Test.createTestingModule({
			imports: [FriendsModule],
			providers: [ChatLikeConsumer],
		}).compile();
		expect(moduleRef.get(ChatLikeConsumer).friends).toBeInstanceOf(FriendsService);
		await moduleRef.close();
	});
});

describe("DELETE /api/friends/:id", () => {
	it("unfriending someone who is not a friend is a 404", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		await http().delete(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(404);
	});
});
