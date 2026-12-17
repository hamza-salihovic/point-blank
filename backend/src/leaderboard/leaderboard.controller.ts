import { Controller, UseGuards, Get } from "@nestjs/common"
import { JwtAuthGuard } from "../auth/jwt-auth.guard"
import { PrismaService } from "../prisma/prisma.service";
import {
	LEADERBOARD_SIZE,
	LeaderboardEntry
} from "@pointblank/shared"

@Controller("leaderboard")
@UseGuards(JwtAuthGuard)
export class LeaderboardController {

	constructor(
		private readonly prismaService: PrismaService
	) {}

	@Get("sp")
	async getSpLeaderboard(): Promise<LeaderboardEntry[]> {
		const leaderboard: LeaderboardEntry[] = [];

		const leaderboardQuery = await this.prismaService.stats.findMany({
			where: { OR: [{ sp_gamesWon: { gt: 0 } }, { sp_gamesLost: { gt: 0 } }] },
			include: { user: { select: { id: true, username: true } } },
			orderBy: [{ sp_gamesWon: "desc" }, { sp_gamesLost: "asc" }],
			take: LEADERBOARD_SIZE
		});

		let rank: number = 1;
		for (const entry of leaderboardQuery) {
			const leaderboardEntry: LeaderboardEntry = {
				rank: rank,
				user: {
					id: entry.user.id,
					username: entry.user.username
				},
				gamesWon: entry.sp_gamesWon,
				gamesLost: entry.sp_gamesLost
			}
			leaderboard.push(leaderboardEntry);
			rank++;
		}

		return (leaderboard)
	}

	@Get("mp")
	async getMpLeaderboard(): Promise<LeaderboardEntry[]> {
		const leaderboard: LeaderboardEntry[] = [];

		const leaderboardQuery = await this.prismaService.stats.findMany({
			where: { OR: [{ mp_gamesWon: { gt: 0 } }, { mp_gamesLost: { gt: 0 } }] },
			include: { user: { select: { id: true, username: true } } },
			orderBy: [{ mp_gamesWon: "desc" }, { mp_gamesLost: "asc" }],
			take: LEADERBOARD_SIZE
		});

		let rank: number = 1;
		for (const entry of leaderboardQuery) {
			const leaderboardEntry: LeaderboardEntry = {
				rank: rank,
				user: {
					id: entry.user.id,
					username: entry.user.username
				},
				gamesWon: entry.mp_gamesWon,
				gamesLost: entry.mp_gamesLost
			}
			leaderboard.push(leaderboardEntry);
			rank++;
		}

		return (leaderboard)
	}
}