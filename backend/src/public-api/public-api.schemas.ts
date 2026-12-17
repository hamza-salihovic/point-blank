import { publicUserSchema, usernameSchema } from "@pointblank/shared";
import { z } from "zod";

// Keep v1 stable as the app adds fields like presence.
export const v1UserSchema = publicUserSchema.pick({ id: true, username: true, avatarUrl: true });
export type V1User = z.infer<typeof v1UserSchema>;

export const renameSchema = z.strictObject({ username: usernameSchema });
export type Rename = z.infer<typeof renameSchema>;

export const v1FriendsSchema = z.object({
  friends: v1UserSchema.array(),
  incoming: v1UserSchema.array(),
  outgoing: v1UserSchema.array(),
  blocked: v1UserSchema.array(),
});
export type V1Friends = z.infer<typeof v1FriendsSchema>;
