import { z } from "zod"
import { publicUserSchema } from "./users";

// ---------- components ----------



// ---------- objects ----------

export const friendDataSchema = z.object({
    friends: z.array(publicUserSchema),
    incoming: z.array(publicUserSchema),
    outgoing: z.array(publicUserSchema),
    blocked: z.array(publicUserSchema)
});

export type FriendData = z.infer<typeof friendDataSchema>;