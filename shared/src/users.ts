import { z } from "zod";

//---------- components ----------
export const userIdSchema = z.uuid();
export const avatarUrlSchema = z.string().nullable();
//export const avatarUrlSchema = z.url({protocol: /^https$/}).nullable();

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

export type MinimalUser = z.infer<typeof minimalUserSchema>;
export type PublicUser = z.infer<typeof publicUserSchema>;