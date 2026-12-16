import { z } from "zod";
import { emailSchema, usernameSchema } from "./auth.js";

//---------- components ----------
export const userIdSchema = z.uuid();
// Includes relative paths from avatar uploads and legacy avatar URLs.
export const avatarUrlSchema = z.string().nullable();

export type UserId = z.infer<typeof userIdSchema>;
export type AvatarUrl = z.infer<typeof avatarUrlSchema>;
export type UrlQuery = {[key: string]: string};

//---------- objects ----------
export const minimalUserSchema = z.object({
	id: userIdSchema,
	username: z.string()
});
export const publicUserSchema = z.object({
	id: userIdSchema,
	username: z.string(),
	avatarUrl: avatarUrlSchema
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
export type UpdateProfilePayload = z.infer<typeof updateProfileSchema>;
