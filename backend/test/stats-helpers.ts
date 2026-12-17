import type { PrismaService } from "../src/prisma/prisma.service";

// Seeding for the stats, achievements, match history and leaderboard tests. Rows are written
// straight to the database: these endpoints only read, and the recorder that fills the tables
// has its own tests (gameRecorder.e2e-spec.ts).

export type StatsRow = {
	sp_gamesWon: number;
	sp_gamesLost: number;
	sp_shotsFired: number;
	sp_playtime: number;
	mp_gamesWon: number;
	mp_gamesLost: number;
	mp_shotsFired: number;
	mp_playtime: number;
};

export type MatchRow = {
	player1Id: string | null;
	player2Id: string | null;
	isBotMatch?: boolean;
	status?: "STARTING" | "IN_PROGRESS" | "FINISHED" | "ABORTED";
	winnerId?: string | null;
	startedAt: Date;
	finishedAt?: Date | null;
};

// A user that never logs in; for players other than the one making the requests
export async function createUser(prisma: PrismaService, username: string): Promise<string> {
	const { id } = await prisma.user.create({
		data: { username, email: `${username}@example.com`, passwordHash: "unused" },
	});
	return id;
}

// Every counter not given is 0, like the column defaults
export async function seedStats(prisma: PrismaService, userId: string, stats: Partial<StatsRow>): Promise<void> {
	await prisma.stats.create({ data: { userId, ...stats } });
}

export async function seedMatch(prisma: PrismaService, match: MatchRow): Promise<string> {
	const { id } = await prisma.match.create({
		data: {
			seed: 1,
			isBotMatch: false,
			status: "FINISHED",
			finishedAt: new Date(match.startedAt.getTime() + 60_000),
			...match,
		},
	});
	return id;
}

// Distinct, increasing start times, so ordering by startedAt is unambiguous
export function minutesAfterEpoch(minutes: number): Date {
	return new Date(Date.UTC(2026, 0, 1) + minutes * 60_000);
}
