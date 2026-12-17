import { cookieHeader } from "./session-cookie";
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
	vi,
} from "vitest";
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

function register(body: object) {
	return http().post("/api/auth/register").send(body);
}

function http() {
	return request(app.getHttpServer());
}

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
			avatarUrl: null,
			presence: { status: "OFFLINE", lastOnline: null }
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
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//verify database
		const baselineQuery = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(baselineQuery).toBe(null);

		//malformatted request
		await http().post("/api/friends/JacobLash")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000")
			.set("Cookie", user1.cookie)
			.send()
			.expect(404);

		//reject self-friending
		await http().post("/api/friends/" + user1.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify that request is in db
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
	});
	it("accept friendship (/friends/:id/accept)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
		
		//---------- accept friend request ----------

		//malformatted request
		await http().post("/api/friends/JacobLash/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(404);

		//reject accepting yourself
		await http().post("/api/friends/" + user2.id + "/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user1.id + "/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});
	});
	it("accept friendship (reverse request)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});
		
		//---------- accept friend request ----------

		//send reverse friend request
		await http().post("/api/friends/" + user1.id)
			.set("Cookie", user2.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});
	});
	it("delete friendship (requester)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});

		//---------- accept friend request ----------

		//accept request
		await http().post("/api/friends/" + user1.id + "/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});

		//---------- delete friendship ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/")
			.set("Cookie", user1.cookie)
			.send()
			.expect(404);

		//reject unfriending yourself
		await http().delete("/api/friends/" + user1.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(200);

		//verify db status
		const deletedRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(deletedRequest).toBe(null);
	});
	it("delete friendship (target)", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- create friend request ----------

		//send request
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const createdRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(createdRequest).toEqual({status: FriendshipStatus.PENDING});

		//---------- accept friend request ----------

		//accept request
		await http().post("/api/friends/" + user1.id + "/accept")
			.set("Cookie", user2.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const acceptedRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(acceptedRequest).toEqual({status: FriendshipStatus.ACCEPTED});

		//---------- delete friendship ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash")
			.set("Cookie", user2.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/")
			.set("Cookie", user2.cookie)
			.send()
			.expect(404);

		//reject unfriending yourself
		await http().delete("/api/friends/" + user2.id)
			.set("Cookie", user2.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user1.id)
			.set("Cookie", user2.cookie)
			.send()
			.expect(200);

		//verify db status
		const deletedRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(deletedRequest).toBe(null);
	});
});
describe("Create and manage blocking relationships", () => {
	it("block a user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//verify database
		const baselineQuery = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(baselineQuery).toBe(null);

		//malformatted request
		await http().post("/api/friends/JacobLash/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().post("/api/friends/00000000-0000-0000-0000-000000000000/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(404);

		//reject self-blocking
		await http().post("/api/friends/" + user1.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().post("/api/friends/" + user2.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
	it("unblock a user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- unblock user ----------

		//malformatted request
		await http().delete("/api/friends/JacobLash/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);

		//unknown user id
		await http().delete("/api/friends/00000000-0000-0000-0000-000000000000/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(404);

		//reject self-unblocking
		await http().delete("/api/friends/" + user1.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(400);
		
		//correct user id
		await http().delete("/api/friends/" + user2.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(204);
		
		//verify db status
		const unblockRequest = await prisma.friendship.findUnique({
			where: { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(unblockRequest).toBe(null);
	});
	it("cannot friend blocked user", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- friend blocked user ----------

		//send request
		await http().post("/api/friends/" + user2.id)
			.set("Cookie", user1.cookie)
			.send()
			.expect(404);
		
		//verify db status
		const friendRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(friendRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
	it("cannot friend user that blocked you", async () => {
		//auth verification
		await http().post("/api/friends/JacobLash/block").send().expect(401);
		const user1 = await signUp("thelash");
		const user2 = await signUp("deadmandanny");

		//---------- block user ----------

		//send request
		await http().post("/api/friends/" + user2.id + "/block")
			.set("Cookie", user1.cookie)
			.send()
			.expect(201);
		
		//verify db status
		const blockRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(blockRequest).toEqual({status: FriendshipStatus.BLOCKED});

		//---------- friend user that blocked me ----------

		//send request
		await http().post("/api/friends/" + user1.id)
			.set("Cookie", user2.cookie)
			.send()
			.expect(404);
		
		//verify db status
		const friendRequest = await prisma.friendship.findUnique({
			select: {status: true},
			where:  { requesterId_targetId: {requesterId: user1.id, targetId: user2.id}}
		});
		expect(friendRequest).toEqual({status: FriendshipStatus.BLOCKED});
	});
});

//---------- regression tests: cases the tests above miss ----------
// The tests above call each endpoint once, on a fresh pair of users. These cover what
// that misses: endpoints called in sequence and the rows they leave behind, the
// FriendsService that other modules (chat, game) will call, and unfriending a stranger.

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

// Bob and alice are friends through bob's request, so the friendship is the {bob, alice} row
async function befriend(alice: TestUser, bob: TestUser): Promise<void> {
	await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
	await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(201);
}

// Alice's block next to bob's row, as the old non-atomic block could leave them
async function leaveBehind(alice: TestUser, bob: TestUser, status: FriendshipStatus): Promise<void> {
	await prisma.friendship.createMany({
		data: [
			{ requesterId: bob.id, targetId: alice.id, status },
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		],
	});
}

// Waits until this many queries wait for a lock in Postgres
async function waitForBlockedQueries(count: number): Promise<void> {
	await vi.waitFor(async () => {
		const waiting = await prisma.$queryRaw<unknown[]>`
			SELECT 1 FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'`;
		expect(waiting).toHaveLength(count);
	}, 3000);
}

// Changes alice's row to bob in an open transaction, sends the request, and commits only once
// the request waits for that row. So the request has read the old status but not yet written.
async function changeRowDuring(
	alice: TestUser,
	bob: TestUser,
	status: FriendshipStatus,
	send: () => request.Test,
): Promise<request.Response> {
	let response: Promise<request.Response> | undefined;
	await prisma.$transaction(async (tx) => {
		await tx.friendship.update({
			where: { requesterId_targetId: { requesterId: alice.id, targetId: bob.id } },
			data: { status },
		});
		response = send().then((res) => res);
		await waitForBlockedQueries(1);
	});
	if (!response) {
		throw new Error("The request was never sent");
	}
	return response;
}

describe("Blocking, removing and accepting at the same time", () => {
	it.each(["accept", "request back"])("a late %s does not overwrite a block", async (kind) => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);

		const path = `/api/friends/${alice.id}${kind === "accept" ? "/accept" : ""}`;
		const res = await changeRowDuring(alice, bob, FriendshipStatus.BLOCKED, () =>
			http().post(path).set("Cookie", bob.cookie));

		expect(res.status).toBe(kind === "accept" ? 404 : 409);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	it.each(["block", "remove"])("%s reports the end of a friendship accepted meanwhile", async (kind) => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);
		const changes: UserId[][] = [];
		const unsubscribe = app.get(FriendsService).onFriendshipChange((a, b) => changes.push([a, b]));

		try {
			const res = await changeRowDuring(alice, bob, FriendshipStatus.ACCEPTED, () =>
				(kind === "block"
					? http().post(`/api/friends/${bob.id}/block`)
					: http().delete(`/api/friends/${bob.id}`)
				).set("Cookie", alice.cookie));

			expect(res.status).toBe(kind === "block" ? 201 : 200);
			expect(changes).toEqual([[alice.id, bob.id]]);
		} finally {
			unsubscribe();
		}
	});

	it("a leftover request cannot be accepted past a block", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await leaveBehind(alice, bob, FriendshipStatus.PENDING);

		await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(404);
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(404);

		expect((await rowsBetween(alice.id, bob.id)).map((row) => row.status).sort()).toEqual([
			FriendshipStatus.BLOCKED,
			FriendshipStatus.PENDING,
		]);
	});
});

// Sends requests between the same two users so that they overlap. The table lock lets reads
// through but holds back writes, so the first request stops at its first write while it holds
// the pair lock. Each later request waits for that pair lock and hasn't read the friendship
// yet. They are sent one by one, each once the one before is waiting, which fixes their order.
async function overlapping(...sends: (() => request.Test)[]): Promise<request.Response[]> {
	const responses: Promise<request.Response>[] = [];
	await prisma.$transaction(async (tx) => {
		await tx.$executeRaw`LOCK TABLE "Friendship" IN SHARE MODE`;
		for (const send of sends) {
			responses.push(send().then((res) => res));
			await waitForBlockedQueries(responses.length);
		}
	});
	return Promise.all(responses);
}

describe("Requests that arrive at the same time", () => {
	const sendRequest = (from: TestUser, to: TestUser) => () =>
		http().post(`/api/friends/${to.id}`).set("Cookie", from.cookie);
	const block = (from: TestUser, to: TestUser) => () =>
		http().post(`/api/friends/${to.id}/block`).set("Cookie", from.cookie);

	it("two users adding each other become friends once", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		const changes: UserId[][] = [];
		const unsubscribe = app.get(FriendsService).onFriendshipChange((a, b) => changes.push([a, b]));

		try {
			const answers = await overlapping(sendRequest(alice, bob), sendRequest(bob, alice));
			expect(answers.map((res) => res.status)).toEqual([201, 201]);
		} finally {
			unsubscribe();
		}

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.ACCEPTED },
		]);
		expect(changes).toEqual([[bob.id, alice.id]]);
		for (const [user, friend] of [[alice, bob], [bob, alice]]) {
			const view = await friendData(user);
			expect(idsOf(view.friends)).toEqual([friend.id]);
			expect({ ...view, friends: [] }).toEqual({ friends: [], incoming: [], outgoing: [], blocked: [] });
		}
	});

	it("the same request sent twice is created once, then refused", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		const answers = await overlapping(sendRequest(alice, bob), sendRequest(alice, bob));

		expect(answers.map((res) => res.status)).toEqual([201, 409]);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.PENDING },
		]);
	});

	it("a request to someone who is just blocking you is refused", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		const answers = await overlapping(block(bob, alice), sendRequest(alice, bob));

		expect(answers.map((res) => res.status)).toEqual([201, 404]);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: bob.id, targetId: alice.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	it("the same block sent twice is created once, then refused", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		const answers = await overlapping(block(alice, bob), block(alice, bob));

		expect(answers.map((res) => res.status)).toEqual([201, 409]);
	});
});

describe("Blocking is all or nothing", () => {
	it("a failed block keeps the friendship", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await befriend(alice, bob);

		// Make Postgres itself refuse the second of the two writes
		await prisma.$executeRawUnsafe(`
			CREATE FUNCTION refuse_block() RETURNS trigger LANGUAGE plpgsql
			AS $$ BEGIN RAISE EXCEPTION 'block refused by test'; END $$`);
		try {
			await prisma.$executeRawUnsafe(`
				CREATE TRIGGER refuse_block BEFORE INSERT ON "Friendship"
				FOR EACH ROW EXECUTE FUNCTION refuse_block()`);
			await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(500);
		} finally {
			await prisma.$executeRawUnsafe("DROP FUNCTION refuse_block() CASCADE");
		}

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: bob.id, targetId: alice.id, status: FriendshipStatus.ACCEPTED },
		]);
	});

	it.each([FriendshipStatus.ACCEPTED, FriendshipStatus.PENDING])(
		"a block hides a leftover %s row from both users",
		async (status) => {
			const alice = await signUp("alice");
			const bob = await signUp("bob");
			await leaveBehind(alice, bob, status);

			const aliceView = await friendData(alice);
			expect(idsOf(aliceView.blocked)).toEqual([bob.id]);
			expect({ ...aliceView, blocked: [] }).toEqual({ friends: [], incoming: [], outgoing: [], blocked: [] });
			expect(await friendData(bob)).toEqual({ friends: [], incoming: [], outgoing: [], blocked: [] });

			const friends = app.get(FriendsService);
			expect(await friends.areFriends(alice.id, bob.id)).toBe(false);
			expect(await friends.areFriends(bob.id, alice.id)).toBe(false);
			expect(await friends.getAcceptedFriendIds(alice.id)).toEqual([]);
			expect(await friends.getAcceptedFriendIds(bob.id)).toEqual([]);
		},
	);
});

describe("DELETE /api/friends/:id/block", () => {
	it("answers 204 when the user was not blocked, and keeps the friendship", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await befriend(alice, bob);

		// From both sides: only bob's call points the same way as the friendship row
		await http().delete(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(204);
		await http().delete(`/api/friends/${alice.id}/block`).set("Cookie", bob.cookie).expect(204);

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: bob.id, targetId: alice.id, status: FriendshipStatus.ACCEPTED },
		]);
	});

	it("does not bring back a leftover friendship the block was hiding", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await leaveBehind(alice, bob, FriendshipStatus.ACCEPTED);

		await http().delete(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(204);

		expect(await rowsBetween(alice.id, bob.id)).toEqual([]);
	});

	it("does not remove a block the other user made", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		await http().delete(`/api/friends/${alice.id}/block`).set("Cookie", bob.cookie).expect(204);

		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.BLOCKED },
		]);
	});

	it("concurrent unblocks all answer 204", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);

		const unblock = () => http().delete(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie);
		const answers = await Promise.all([unblock(), unblock(), unblock(), unblock()]);

		expect(answers.map((res) => res.status)).toEqual([204, 204, 204, 204]);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([]);
	});
});

describe("FriendsService for other modules", () => {
	it("getBlockedPeerIds finds blocks in both directions", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		const carol = await signUp("carol");
		const dave = await signUp("dave");
		await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);
		await http().post(`/api/friends/${alice.id}/block`).set("Cookie", carol.cookie).expect(201);
		await befriend(alice, dave);
		const friends = app.get(FriendsService);

		expect(await friends.getBlockedPeerIds(alice.id, [bob.id, carol.id, dave.id])).toEqual(new Set([bob.id, carol.id]));
		expect(await friends.getBlockedPeerIds(alice.id, [])).toEqual(new Set());
	});

	it("areFriends and getAcceptedFriendIds need an accepted request", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		const friends = app.get(FriendsService);
		await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
		expect(await friends.areFriends(alice.id, bob.id), "pending").toBe(false);
		expect(await friends.getAcceptedFriendIds(alice.id), "pending").toEqual([]);

		await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(201);
		expect(await friends.areFriends(alice.id, bob.id)).toBe(true);
		expect(await friends.areFriends(bob.id, alice.id)).toBe(true);
		expect(await friends.getAcceptedFriendIds(alice.id)).toEqual([bob.id]);
		expect(await friends.getAcceptedFriendIds(bob.id)).toEqual([alice.id]);
	});

	it("onFriendshipChange reports friendships that start or end, until unsubscribed", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		const changes: UserId[][] = [];
		const unsubscribe = app.get(FriendsService).onFriendshipChange((a, b) => changes.push([a, b]));
		try {
			// A request that is declined, and a block between strangers, change no friendship
			await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
			await http().delete(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(200);
			await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);
			await http().delete(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(204);
			expect(changes).toEqual([]);

			await befriend(alice, bob);
			expect(changes, "accepted").toEqual([[alice.id, bob.id]]);
			await http().delete(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(200);
			expect(changes.slice(1), "removed").toEqual([[bob.id, alice.id]]);

			// Requests in both directions accept each other
			await http().post(`/api/friends/${alice.id}`).set("Cookie", bob.cookie).expect(201);
			await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);
			expect(changes.slice(2), "accepted by a request back").toEqual([[alice.id, bob.id]]);
			await http().post(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(201);
			expect(changes.slice(3), "blocked").toEqual([[alice.id, bob.id]]);
		} finally {
			unsubscribe();
		}

		await http().delete(`/api/friends/${bob.id}/block`).set("Cookie", alice.cookie).expect(204);
		await befriend(alice, bob);
		expect(changes, "after unsubscribing").toHaveLength(4);
	});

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

describe("POST /api/friends/:id/accept", () => {
	it("accepting when they never sent a request is a 404", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");
		await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(404);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([]);

		// Nor can you accept the request you sent yourself
		await http().post(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(201);
		await http().post(`/api/friends/${bob.id}/accept`).set("Cookie", alice.cookie).expect(404);
		expect(await rowsBetween(alice.id, bob.id)).toEqual([
			{ requesterId: alice.id, targetId: bob.id, status: FriendshipStatus.PENDING },
		]);
	});
});

describe("DELETE /api/friends/:id", () => {
	it("unfriending someone who is not a friend is a 404", async () => {
		const alice = await signUp("alice");
		const bob = await signUp("bob");

		await http().delete(`/api/friends/${bob.id}`).set("Cookie", alice.cookie).expect(404);
	});
});
