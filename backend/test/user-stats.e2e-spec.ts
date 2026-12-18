import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import {
	MATCH_HISTORY_SIZE,
	type Achievement,
	achievementSchema,
	matchEntrySchema,
	userExtendedStatsSchema,
} from "@pointblank/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { type Player, profileHarness } from "./profile-helpers";
import { createUser, minutesAfterEpoch, seedMatch, seedStats, type StatsRow } from "./stats-helpers";

let app: INestApplication;
let prisma: PrismaService;
let viewer: Player;

const { http, signUp } = profileHarness(() => app);

beforeAll(async () => {
	app = await createTestApp();
	prisma = app.get(PrismaService);
});

afterAll(async () => {
	await app.close();
});

beforeEach(async () => {
	await resetDatabase(app);
	viewer = await signUp("viewer");
});

function get(userId: string, resource: "stats" | "achievements" | "matches") {
	return http().get(`/api/users/${userId}/${resource}`).set("Cookie", viewer.cookie).expect(200);
}

async function playerWithStats(username: string, stats: Partial<StatsRow>): Promise<string> {
	const id = await createUser(prisma, username);
	await seedStats(prisma, id, stats);
	return id;
}

describe.each(["stats", "achievements", "matches"] as const)("GET /api/users/:id/%s", (resource) => {
	it("needs a session", async () => {
		await http().get(`/api/users/${viewer.id}/${resource}`).expect(401);
	});

	it("rejects an id that is not a UUID", async () => {
		await http().get(`/api/users/not-a-uuid/${resource}`).set("Cookie", viewer.cookie).expect(400);
	});

	it("answers 404 for an unknown user", async () => {
		await http().get(`/api/users/${randomUUID()}/${resource}`).set("Cookie", viewer.cookie).expect(404);
	});
});

describe("GET /api/users/:id/stats", () => {
	it("derives played games, win/loss ratio and shots per minute for each mode and in total", async () => {
		const id = await playerWithStats("alice", {
			sp_gamesWon: 3, sp_gamesLost: 1, sp_shotsFired: 30, sp_playtime: 600,
			mp_gamesWon: 1, mp_gamesLost: 3, mp_shotsFired: 90, mp_playtime: 1200,
		});

		const res = await get(id, "stats");

		expect(res.body).toMatchObject({
			userId: id,
			sp_gamesWon: 3, sp_gamesLost: 1, sp_shotsFired: 30, sp_playtime: 600,
			sp_gamesPlayed: 4, sp_winLossRatio: 3, sp_roundsPerMinute: 3,
			mp_gamesWon: 1, mp_gamesLost: 3, mp_shotsFired: 90, mp_playtime: 1200,
			mp_gamesPlayed: 4, mp_roundsPerMinute: 4.5,
			gamesWon: 4, gamesLost: 4, shotsFired: 120, playtime: 1800,
			gamesPlayed: 8, winLossRatio: 1, roundsPerMinute: 4,
		});
		expect(res.body.mp_winLossRatio).toBeCloseTo(1 / 3);
	});

	it("uses shot counts for rounds per minute when recorded playtime is zero", async () => {
		const id = await playerWithStats("alice", { sp_shotsFired: 2, mp_shotsFired: 3 });
		const res = await get(id, "stats");
		expect(res.body).toMatchObject({ sp_roundsPerMinute: 2, mp_roundsPerMinute: 3, roundsPerMinute: 5 });
	});

	it("uses wins as the ratio until the first loss", async () => {
		const id = await playerWithStats("alice", { sp_gamesWon: 2, mp_gamesWon: 1 });
		const res = await get(id, "stats");
		expect(res.body).toMatchObject({ sp_winLossRatio: 2, mp_winLossRatio: 1, winLossRatio: 3 });
	});

	it("matches the shared contract, fractional ratios included", async () => {
		const id = await playerWithStats("alice", { mp_gamesWon: 1, mp_gamesLost: 2, mp_shotsFired: 3, mp_playtime: 120 });

		const res = await get(id, "stats");

		expect(() => userExtendedStatsSchema.parse(res.body)).not.toThrow();
	});

	// A division by zero becomes NaN or Infinity, which JSON sends as null
	it.each([
		{ name: "a player with no Stats row yet", stats: null },
		{ name: "a player with wins but no losses or playtime", stats: { sp_gamesWon: 2, mp_gamesWon: 1 } },
	])("sends only finite numbers for $name", async ({ stats }) => {
		const id = await createUser(prisma, "alice");
		if (stats !== null) {
			await seedStats(prisma, id, stats);
		}

		const res = await get(id, "stats");

		const { userId, ...numbers } = res.body;
		expect(userId).toBe(id);
		for (const [key, value] of Object.entries(numbers)) {
			expect(Number.isFinite(value), `${key} = ${String(value)}`).toBe(true);
		}
	});

	it("reports zero games for a player with no Stats row yet", async () => {
		const id = await createUser(prisma, "newbie");

		const res = await get(id, "stats");

		expect(res.body).toMatchObject({ gamesPlayed: 0, gamesWon: 0, gamesLost: 0, shotsFired: 0, playtime: 0 });
	});
});

describe("GET /api/users/:id/achievements", () => {
	const HOUR = 3600;

	function unlockedNames(achievements: Achievement[]): string[] {
		return achievements.filter((a) => a.unlocked).map((a) => a.name).sort();
	}

	it("lists every achievement, all locked, for a new player", async () => {
		const id = await createUser(prisma, "newbie");

		const res = await get(id, "achievements");

		expect(() => z.array(achievementSchema).min(1).parse(res.body)).not.toThrow();
		const names = res.body.map((a: Achievement) => a.name);
		expect(new Set(names).size).toBe(names.length);
		expect(unlockedNames(res.body)).toEqual([]);
	});

	it("unlocks the first achievement of each kind", async () => {
		const id = await playerWithStats("rookie", {
			sp_gamesWon: 1, mp_gamesLost: 1, sp_shotsFired: 1, sp_playtime: HOUR + 1,
		});

		const res = await get(id, "achievements");

		expect(unlockedNames(res.body)).toEqual([
			"Bang!",
			"My first win!",
			"The first one hurts the most",
			"This is kinda fun~",
		].sort());
	});

	it.each([
		{ wins: 9, unlocked: false },
		{ wins: 10, unlocked: true },
	])("counts single and multiplayer wins together: $wins wins -> unlocked $unlocked", async ({ wins, unlocked }) => {
		const id = await playerWithStats("alice", { sp_gamesWon: wins - 5, mp_gamesWon: 5 });

		const res = await get(id, "achievements");

		const tenWins = res.body.find((a: Achievement) => a.name === "Starting to get the hang of this");
		expect(tenWins?.unlocked).toBe(unlocked);
	});

	it("evaluates each player on their own stats", async () => {
		const veteran = await playerWithStats("veteran", {
			sp_gamesWon: 418, mp_gamesLost: 418, sp_shotsFired: 418, sp_playtime: 418 * HOUR,
		});
		const newbie = await createUser(prisma, "newbie");

		const veteranRes = await get(veteran, "achievements");
		const newbieRes = await get(newbie, "achievements");

		expect(veteranRes.body.every((a: Achievement) => a.unlocked)).toBe(true);
		expect(unlockedNames(newbieRes.body)).toEqual([]);
	});
});

describe("GET /api/users/:id/matches", () => {
	let alice: string;
	let bob: string;

	beforeEach(async () => {
		[alice, bob] = await Promise.all(["alice", "bob"].map((name) => createUser(prisma, name)));
	});

	it("is empty for a player who never played", async () => {
		const res = await get(alice, "matches");
		expect(res.body).toEqual([]);
	});

	it("lists the player's matches from either seat, newest first", async () => {
		const asPlayer1 = await seedMatch(prisma, { player1Id: alice, player2Id: bob, winnerId: alice, startedAt: minutesAfterEpoch(1) });
		const botMatch = await seedMatch(prisma, { player1Id: alice, player2Id: null, isBotMatch: true, startedAt: minutesAfterEpoch(3) });
		const asPlayer2 = await seedMatch(prisma, { player1Id: bob, player2Id: alice, winnerId: bob, startedAt: minutesAfterEpoch(2) });
		await seedMatch(prisma, { player1Id: bob, player2Id: null, isBotMatch: true, startedAt: minutesAfterEpoch(4) });

		const res = await get(alice, "matches");

		expect(res.body.map((m: { id: string }) => m.id)).toEqual([botMatch, asPlayer2, asPlayer1]);
	});

	it("sends only the match's own fields", async () => {
		const startedAt = minutesAfterEpoch(1);
		const finishedAt = minutesAfterEpoch(2);
		const id = await seedMatch(prisma, { player1Id: alice, player2Id: bob, winnerId: bob, startedAt, finishedAt });

		const res = await get(alice, "matches");

		expect(res.body).toEqual([{
			id,
			player1Id: alice,
			player2Id: bob,
			isBotMatch: false,
			status: "FINISHED",
			winnerId: bob,
			startedAt: startedAt.toISOString(),
			finishedAt: finishedAt.toISOString(),
		}]);
	});

	it("matches the shared contract as received over JSON", async () => {
		await seedMatch(prisma, { player1Id: alice, player2Id: bob, startedAt: minutesAfterEpoch(1) });
		await seedMatch(prisma, { player1Id: alice, player2Id: null, status: "IN_PROGRESS", finishedAt: null, startedAt: minutesAfterEpoch(2) });

		const res = await get(alice, "matches");

		expect(() => z.array(matchEntrySchema).parse(res.body)).not.toThrow();
	});

	it(`returns at most the ${MATCH_HISTORY_SIZE} newest matches`, async () => {
		const total = MATCH_HISTORY_SIZE + 2;
		for (let minute = 0; minute < total; minute++) {
			await seedMatch(prisma, { player1Id: alice, player2Id: bob, startedAt: minutesAfterEpoch(minute) });
		}

		const res = await get(alice, "matches");

		expect(res.body).toHaveLength(MATCH_HISTORY_SIZE);
		expect(res.body.at(-1).startedAt).toBe(minutesAfterEpoch(total - MATCH_HISTORY_SIZE).toISOString());
	});
});
