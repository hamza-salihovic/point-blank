import { z } from "zod";

export const PRESENCE_STATUSES = ["ONLINE", "IN_GAME", "OFFLINE"] as const;

export const presenceStatusSchema = z.enum(PRESENCE_STATUSES);

// Presence as one viewer sees it. A block in either direction masks it as OFFLINE with
// lastOnline null; otherwise lastOnline is set only while OFFLINE (null if never stored).
export const presenceSnapshotSchema = z.object({
  status: presenceStatusSchema,
  lastOnline: z.iso.datetime().nullable(),
});

// Real-time Socket.IO `presence:update` payload for a specific user.
export const userPresenceSchema = presenceSnapshotSchema.extend({
  userId: z.uuid(),
});

export type PresenceStatus = z.infer<typeof presenceStatusSchema>;
export type PresenceSnapshot = z.infer<typeof presenceSnapshotSchema>;
export type UserPresence = z.infer<typeof userPresenceSchema>;
