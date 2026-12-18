import {
	Logger, BadRequestException, Body, NotFoundException, Patch, Post, Req, Res,
	UploadedFile, UseInterceptors
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import {
	AuthUser, type AvatarUser, AVATAR_MAX_BYTES, UpdateProfilePayload, updateProfileSchema, UrlQuery
} from "@pointblank/shared"
import { Controller, Get, Param, HttpException, UseGuards, Query } from "@nestjs/common";
import { 
	PublicUser,
	UserId,
	userIdSchema,
	usernameSchema,
	MinimalUser,
	UserStats,
	UserExtendedStats,
	Achievement,
	AchievementRequirement,

	MatchEntry,
	MATCH_HISTORY_SIZE
} from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FriendsService } from "../friends/friends.service";
import { toPublicUser } from "../presence/presence-policy";
import { PresenceStore } from "../presence/presence-store";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { AvatarLimit } from "./avatar-limit";
import { AvatarStorage } from "./avatar-storage";
import { UsersService } from "./users.service";
import { z } from "zod"

function winLossRatio(wins: number, losses: number): number {
	return losses === 0 ? wins : wins / losses;
}

function roundsPerMinute(shots: number, seconds: number): number {
	return seconds === 0 ? shots : shots / (seconds / 60);
}

@Controller("users")
@UseGuards(JwtAuthGuard)
export class UsersController {
	private readonly logger = new Logger(UsersController.name);

	private readonly blankAchievements: Achievement[] = [
		//playtime
		{name: "This is kinda fun~", unlocked: false, requirement:{stat: "playtime", value: 3600, operation: "greater"}},
		{name: "I feel like I've seen this before-", unlocked: false, requirement:{stat: "playtime", value: 10*3600, operation: "greater"}},
		{name: "What if we added a cute anime girl?", unlocked: false, requirement:{stat: "playtime", value: 20*3600, operation: "greater"}},
		{name: "Just one more game...", unlocked: false, requirement:{stat: "playtime", value: 50*3600, operation: "greater"}},
		{name: "I swear I'm not addicted D:", unlocked: false, requirement:{stat: "playtime", value: 100*3600, operation: "greater"}},
		
		//wins
		{name: "My first win!", unlocked: false, requirement:{stat: "gamesWon", value: 0, operation: "greater"}},
		{name: "Starting to get the hang of this", unlocked: false, requirement:{stat: "gamesWon", value: 9, operation: "greater"}},
		{name: "Locked in (do not disturb)", unlocked: false, requirement:{stat: "gamesWon", value: 49, operation: "greater"}},
		{name: "Esports pro", unlocked: false, requirement:{stat: "gamesWon", value: 99, operation: "greater"}},

		//losses
		{name: "The first one hurts the most", unlocked: false, requirement:{stat: "gamesLost", value: 0, operation: "greater"}},
		{name: "Please be nice, I'm baby!", unlocked: false, requirement:{stat: "gamesLost", value: 9, operation: "greater"}},
		{name: "asghafbopfnuaio", unlocked: false, requirement:{stat: "gamesLost", value: 49, operation: "greater"}},
		{name: "...", unlocked: false, requirement:{stat: "gamesLost", value: 99, operation: "greater"}},

		//shotsFired
		{name: "Bang!", unlocked: false, requirement:{stat: "shotsFired", value: 0, operation: "greater"}},
		{name: "Magdump", unlocked: false, requirement:{stat: "shotsFired", value: 7, operation: "greater"}},
		{name: "Filling people with lead", unlocked: false, requirement:{stat: "shotsFired", value: 49, operation: "greater"}},
		{name: "Who needs to reload when you can just keep shooting?", unlocked: false, requirement:{stat: "shotsFired", value: 99, operation: "greater"}},

		//teapots
		{name: "This game is a teapot!", unlocked: false, requirement:{stat: "playtime", value: 418*3600-1, operation: "greater"}},
		{name: "I'm a teapot!", unlocked: false, requirement:{stat: "gamesWon", value: 417, operation: "greater"}},
		{name: "I'm not a teapot!", unlocked: false, requirement:{stat: "gamesLost", value: 417, operation: "greater"}},
		{name: "Shooting my teapot!", unlocked: false, requirement:{stat: "shotsFired", value: 417, operation: "greater"}},
		{name: "We are teapots!", unlocked: false, requirement:{stat: "gamesPlayed", value: 417, operation: "greater"}},
	];

	constructor(
		private readonly prismaService: PrismaService,
		private readonly users: UsersService,
		private readonly avatars: AvatarStorage,
		private readonly friendsService: FriendsService,
		private readonly presenceStore: PresenceStore,
	) {}

	@Get()
	async getAllUsers(@Query() query: UrlQuery): Promise<MinimalUser[]> {
		if (!("search" in query)) {
			throw new HttpException("Need search string", 400);
		}


		let search: string;
		try {
			search = z.string().parse(query["search"]).toLowerCase();
		}
		catch {
			throw new HttpException("Search input must be a string", 400);
		}


		if (search.length < 1) {
			throw new HttpException("Emtpy search key", 400);
		}

		return await this.prismaService.user.findMany({
			select: { id: true, username: true },
			where: {username: {contains: search}},
			orderBy: { username: "asc" },
			take: 10
		});
	}
	
	@Patch("me")
	updateProfile(
		@Req() req: AuthedRequest,
		@Body(new ZodBodyPipe(updateProfileSchema)) body: UpdateProfilePayload
	): Promise<AuthUser> {
		return this.users.updateProfile(req.userId, body);
	}

	@Post("me/avatar")
	@UseInterceptors(AvatarLimit, FileInterceptor("avatar", {
		limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 0, parts: 1 }
	}))
	uploadAvatar(
		@Req() req: AuthedRequest,
		@UploadedFile() file: { buffer: Buffer } | undefined
	): Promise<AvatarUser> {
		if (file === undefined) {
			throw new BadRequestException("Send the image in the form field \"avatar\"");
		}
		return this.users.setAvatar(req.userId, file.buffer);
	}

	@Get("avatars/:file")
	async getAvatar(@Param("file") file: string, @Res() res: Response): Promise<void> {
		if (!this.avatars.isFileName(file)) {
			throw new NotFoundException();
		}
		await new Promise<void>((resolve, reject) => {
			res.sendFile(file, {
				root: this.avatars.dir,
				headers: {
					// Private: a shared cache would serve the image without a session
					"Cache-Control": "private, max-age=31536000, immutable",
					"X-Content-Type-Options": "nosniff"
				}
			}, (err) => {
				// Once the headers are out, an error only means the browser went away
				if (err && !res.headersSent) {
					res.setHeader("Cache-Control", "no-store");
					const error = err as NodeJS.ErrnoException & { status?: number };
					if (error.code === "ENOENT") {
						reject(new NotFoundException());
					} else {
						this.logger.warn(`Avatar read failed for ${file}: ${error.message}`);
						reject(new HttpException("Cannot serve avatar", error.status === 416 ? 416 : 500));
					}
				} else {
					resolve();
				}
			});
		});
	}

	// Takes a user ID or a username. A username has at most 20 characters and no "-", so it can't look like a UUID
	@Get(":handle")
	async getUser(@Param("handle") handle: string, @Req() req: AuthedRequest): Promise<PublicUser> {
		const id = userIdSchema.safeParse(handle);
		const username = usernameSchema.safeParse(handle);
		if (!id.success && !username.success) {
			throw new HttpException("Malformatted user ID or username", 400);
		}

		const user = await this.prismaService.user.findUnique({
			select: {id: true, username: true, avatarUrl: true, lastOnline: true},
			where: id.success ? {id: id.data} : {username: username.data}
		});
		if (user === null) {
			throw new HttpException("Unknown user", 404);
		}

		const blocked = await this.friendsService.isBlockedBetween(req.userId, user.id);
		return (toPublicUser(user, this.presenceStore.getStatus(user.id), blocked));
	}

	@Get(":id/matches")
	async getUserMatches( @Param("id") id: string): Promise<MatchEntry[]> {
		let parsedId: UserId;
		try {
			parsedId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		const user = await this.prismaService.user.findUnique({
			select: {id: true, username: true, avatarUrl: true},
			where: {id: parsedId}
		});
		if (user === null) {
			throw new HttpException("Unknown user ID", 404);
		}

		const matchQuery = await this.prismaService.match.findMany({
			where: {OR: [{player1Id: user.id}, {player2Id: user.id}]},
			orderBy: {startedAt: "desc"},
			take: MATCH_HISTORY_SIZE
		});

		const matchHistory: MatchEntry[] = [];

		for (const match of matchQuery) {
			const entry: MatchEntry = {
				id: match.id,
				player1Id: match.player1Id,
				player2Id: match.player2Id,
				isBotMatch: match.isBotMatch,
				status: match.status,
				winnerId: match.winnerId,
				startedAt: match.startedAt.toISOString(),
				finishedAt: match.finishedAt?.toISOString() ?? null
			}
			matchHistory.push(entry);
		}
		return (matchHistory);
	}

	// ---------- Stats ----------

	private extendStats(stats: UserStats|null): UserExtendedStats {
		if (stats === null) {
			stats = {
				userId: "",

				sp_gamesWon: 0,
				sp_gamesLost: 0,
				sp_shotsFired: 0,
				sp_playtime: 0,

				mp_gamesWon: 0,
				mp_gamesLost: 0,
				mp_shotsFired: 0,
				mp_playtime: 0
			}
		}

		const extendedStats: UserExtendedStats = {
			userId: stats.userId,

			sp_gamesWon: stats.sp_gamesWon,
			sp_gamesLost: stats.sp_gamesLost,
			sp_shotsFired: stats.sp_shotsFired,
			sp_playtime: stats.sp_playtime,
			sp_gamesPlayed: stats.sp_gamesLost + stats.sp_gamesWon,
			sp_winLossRatio: winLossRatio(stats.sp_gamesWon, stats.sp_gamesLost),
			sp_roundsPerMinute: roundsPerMinute(stats.sp_shotsFired, stats.sp_playtime),

			mp_gamesWon: stats.mp_gamesWon,
			mp_gamesLost: stats.mp_gamesLost,
			mp_shotsFired: stats.mp_shotsFired,
			mp_playtime: stats.mp_playtime,
			mp_gamesPlayed: stats.mp_gamesLost + stats.mp_gamesWon,
			mp_winLossRatio: winLossRatio(stats.mp_gamesWon, stats.mp_gamesLost),
			mp_roundsPerMinute: roundsPerMinute(stats.mp_shotsFired, stats.mp_playtime),

			gamesWon: stats.sp_gamesWon + stats.mp_gamesWon,
			gamesLost: stats.sp_gamesLost + stats.mp_gamesLost,
			shotsFired: stats.sp_shotsFired + stats.mp_shotsFired,
			playtime: stats.sp_playtime + stats.mp_playtime,
			gamesPlayed: stats.sp_gamesLost + stats.sp_gamesWon + stats.mp_gamesLost + stats.mp_gamesWon,
			winLossRatio: winLossRatio(stats.sp_gamesWon + stats.mp_gamesWon, stats.sp_gamesLost + stats.mp_gamesLost),
			roundsPerMinute: roundsPerMinute(stats.sp_shotsFired + stats.mp_shotsFired, stats.sp_playtime + stats.mp_playtime),
		}

		return (extendedStats);
	}

	@Get(":id/stats")
	async getUserStats( @Param("id") id: string): Promise<UserExtendedStats | null> {
		let parsedId: UserId;
		try {
			parsedId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		const user = await this.prismaService.user.findUnique({
			select: {id: true, username: true, avatarUrl: true},
			where: {id: parsedId}
		});
		if (user === null) {
			throw new HttpException("Unknown user ID", 404);
		}

		const stats: UserStats|null = await this.prismaService.stats.findUnique({
			where: {userId: parsedId}
		});

		const extendedStats = this.extendStats(stats);
		extendedStats.userId = parsedId;

		return (extendedStats);
	}

	// ---------- Achievements ----------

	private getStat(stats: UserExtendedStats, name: string): number {
		if (Object.keys(stats).includes(name)) {
			const key = name as keyof typeof stats;
			const stat = stats[key];
			if (typeof stat === 'string')
				return (0)
			return (stat);
		}
		console.warn("Achievements: Unknown stat key \""+ name + "\" in achievement")
		return (0);
	}

	private evaluateAchievement(achievement: Achievement, stats: UserExtendedStats): Achievement {
		const clone: Achievement = structuredClone(achievement);
		const requirement: AchievementRequirement = achievement.requirement;
		switch (requirement.operation) {
			case "greater": {
				clone.unlocked = this.getStat(stats, requirement.stat) > requirement.value
				break;
			};
			case "smaller": {
				clone.unlocked = this.getStat(stats, requirement.stat) < requirement.value
				break;
			};
			case "equal": {
				clone.unlocked = this.getStat(stats, requirement.stat) === requirement.value
				break;
			};
			default: {
				console.warn("Achievements: Unknown achievement operation \"" + requirement.operation + "\"");
			};
		}
		return (clone);
	}

	@Get(":id/achievements")
	async getUserAchievements( @Param("id") id: string): Promise<Achievement[]> {
		let parsedId: UserId;
		try {
			parsedId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		const user = await this.prismaService.user.findUnique({
			select: {id: true, username: true, avatarUrl: true},
			where: {id: parsedId}
		});
		if (user === null) {
			throw new HttpException("Unknown user ID", 404);
		}

		const stats: UserStats|null = await this.prismaService.stats.findUnique({
			where: {userId: parsedId}
		});
		const extendedStats = this.extendStats(stats);

		const achievements: Achievement[] = [];
		for (let i= 0; i < this.blankAchievements.length; i++) {
			achievements.push(this.evaluateAchievement(this.blankAchievements[i], extendedStats));
		}

		return (achievements);
	}
}
