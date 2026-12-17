import type { INestApplication } from "@nestjs/common";
import { LEADERBOARD_SIZE, leaderboardSchema } from "@pointblank/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";
import { type Player, profileHarness } from "./profile-helpers";
import { createUser, seedStats, type StatsRow } from "./stats-helpers";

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
	// Has no Stats row, so never shows up on a board
	viewer = await signUp("viewer");
});

// Both boards work the same way and differ only in which counters they read
const MODES = [
	{ mode: "sp", other: "mp" },
	{ mode: "mp", other: "sp" },
] as const;

describe.each(MODES)("GET /api/leaderboard/$mode", ({ mode, other }) => {
	const path = `/api/leaderboard/${mode}`;

	function getBoard() {
		return http().get(path).set("Cookie", viewer.cookie).expect(200);
	}

	// Stats for this board's mode only
	function record(gamesWon: number, gamesLost: number): Partial<StatsRow> {
		return { [`${mode}_gamesWon`]: gamesWon, [`${mode}_gamesLost`]: gamesLost };
	}

	async function seedPlayer(username: string, stats: Partial<StatsRow>): Promise<string> {
		const id = await createUser(prisma, username);
		await seedStats(prisma, id, stats);
		return id;
	}

	it("needs a session", async () => {
		await http().get(path).expect(401);
	});

	it("is empty when nobody has played", async () => {
		const res = await getBoard();
		expect(res.body).toEqual([]);
	});

	it("ranks players by games won, starting at rank 1, in the shared contract", async () => {
		const low = await seedPlayer("low", record(1, 0));
		const top = await seedPlayer("top", record(9, 4));
		const mid = await seedPlayer("mid", record(5, 2));

		const res = await getBoard();

		expect(() => leaderboardSchema.parse(res.body)).not.toThrow();
		expect(res.body).toEqual([
			{ rank: 1, user: { id: top, username: "top" }, gamesWon: 9, gamesLost: 4 },
			{ rank: 2, user: { id: mid, username: "mid" }, gamesWon: 5, gamesLost: 2 },
			{ rank: 3, user: { id: low, username: "low" }, gamesWon: 1, gamesLost: 0 },
		]);
	});

	it("excludes other-mode players and ranks players with only losses", async () => {
		await seedPlayer("other", { [`${other}_gamesWon`]: 1 });
		await seedPlayer("rookie", record(0, 1));

		const res = await getBoard();
		expect(res.body).toMatchObject([{ rank: 1, user: { username: "rookie" } }]);
	});

	it("breaks a tie in wins by fewer losses", async () => {
		// Created in the "wrong" order, so insertion order cannot pass the test by accident
		await seedPlayer("worse", record(3, 5));
		await seedPlayer("better", record(3, 1));

		const res = await getBoard();

		expect(res.body.map((e: { user: { username: string } }) => e.user.username)).toEqual(["better", "worse"]);
	});

	it(`counts only ${mode} games, not ${other} games`, async () => {
		await seedPlayer("specialist", { ...record(2, 1), [`${other}_gamesWon`]: 50, [`${other}_gamesLost`]: 40 });

		const res = await getBoard();

		expect(res.body).toMatchObject([{ user: { username: "specialist" }, gamesWon: 2, gamesLost: 1 }]);
	});

	it(`returns at most ${LEADERBOARD_SIZE} players, the best ones`, async () => {
		const total = LEADERBOARD_SIZE + 3;
		for (let wins = 0; wins < total; wins++) {
			await seedPlayer(`player${wins}`, record(wins, 0));
		}

		const res = await getBoard();

		expect(res.body).toHaveLength(LEADERBOARD_SIZE);
		expect(res.body[0]).toMatchObject({ rank: 1, gamesWon: total - 1 });
		expect(res.body.at(-1)).toMatchObject({ rank: LEADERBOARD_SIZE, gamesWon: total - LEADERBOARD_SIZE });
	});

	it("shows only the id and username of each player", async () => {
		await seedPlayer("alice", record(1, 1));

		const res = await getBoard();

		expect(Object.keys(res.body[0].user).sort()).toEqual(["id", "username"]);
	});
});
