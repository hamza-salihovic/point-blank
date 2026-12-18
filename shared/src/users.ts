import { z } from "zod";
import { emailSchema, usernameSchema } from "./auth.js";
import { presenceSnapshotSchema } from "./presence.js";

//---------- components ----------
export const MATCH_HISTORY_SIZE = 20;

export const userIdSchema = z.uuid();
// Includes relative paths from avatar uploads and legacy avatar URLs.
export const avatarUrlSchema = z.string().nullable();

export const achievementRequirementOperatorSchema = z.enum(["greater", "smaller", "equal"]);

export const matchEntrySchema = z.object({
	id: z.uuid(),
	//seed: z.number().int(),
	player1Id: z.string().nullable(),
	player2Id: z.string().nullable(),
	isBotMatch: z.boolean(),
	status: z.string(),
	winnerId: z.string().nullable(),
	startedAt: z.iso.datetime(),
	finishedAt: z.iso.datetime().nullable()
});

export type UserId = z.infer<typeof userIdSchema>;
export type AvatarUrl = z.infer<typeof avatarUrlSchema>;
export type UrlQuery = {[key: string]: string};

export type AchievementRequirementOperator = z.infer<typeof achievementRequirementOperatorSchema>;

export type MatchEntry = z.infer<typeof matchEntrySchema>;

//---------- objects ----------
export const minimalUserSchema = z.object({
	id: userIdSchema,
	username: z.string()
});
export const publicUserSchema = z.object({
	id: userIdSchema,
	username: z.string(),
	avatarUrl: avatarUrlSchema,
	presence: presenceSnapshotSchema
});

export const avatarUserSchema = publicUserSchema.pick({ id: true, username: true, avatarUrl: true });

export const userStatsSchema = z.object({
	userId: userIdSchema,

	sp_gamesWon: z.number().int(),
	sp_gamesLost: z.number().int(),
	sp_shotsFired: z.number().int(),
	sp_playtime: z.number().int(),

	mp_gamesWon: z.number().int(),
	mp_gamesLost: z.number().int(),
	mp_shotsFired: z.number().int(),
	mp_playtime: z.number().int()
});
export const userExtendedStatsSchema = z.object({
	userId: userIdSchema,

	gamesWon: z.number().int(),
	gamesLost: z.number().int(),
	shotsFired: z.number().int(),
	playtime: z.number().int(),
	gamesPlayed: z.number().int(),
	winLossRatio: z.number(),
	roundsPerMinute: z.number(),

	sp_gamesWon: z.number().int(),
	sp_gamesLost: z.number().int(),
	sp_shotsFired: z.number().int(),
	sp_playtime: z.number().int(),
	sp_gamesPlayed: z.number().int(),
	sp_winLossRatio: z.number(),
	sp_roundsPerMinute: z.number(),

	mp_gamesWon: z.number().int(),
	mp_gamesLost: z.number().int(),
	mp_shotsFired: z.number().int(),
	mp_playtime: z.number().int(),
	mp_gamesPlayed: z.number().int(),
	mp_winLossRatio: z.number(),
	mp_roundsPerMinute: z.number(),
});

export const achievementRequirementSchema = z.object({
	stat: z.string(),
	value: z.number(),
	operation: achievementRequirementOperatorSchema
});
export const achievementSchema = z.object({
	name: z.string(),
	unlocked: z.boolean(),
	requirement: achievementRequirementSchema
});

// POST /api/users/me/avatar: the upload form checks these too, before it sends the file
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_MAX_PIXELS = 16_000_000;
export const AVATAR_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

// PATCH /api/users/me: either field or both, under the same rules as registration
export const updateProfileSchema = z
	.object({
		username: usernameSchema.optional(),
		email: emailSchema.optional(),
		currentPassword: z.string().max(64).optional()
	})
	.refine(
		(profile) => profile.username !== undefined || profile.email !== undefined,
		"Change at least the username or the email"
	);

export type MinimalUser = z.infer<typeof minimalUserSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;
export type AvatarUser = z.infer<typeof avatarUserSchema>;

export type UserStats = z.infer<typeof userStatsSchema>;
export type UserExtendedStats = z.infer<typeof userExtendedStatsSchema>;

export type AchievementRequirement = z.infer<typeof achievementRequirementSchema>;
export type Achievement = z.infer<typeof achievementSchema>;
export type UpdateProfilePayload = z.infer<typeof updateProfileSchema>;
