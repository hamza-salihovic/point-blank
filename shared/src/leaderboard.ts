import { z } from "zod";
import { minimalUserSchema } from "./users";

// ---------- components ----------

// The server sends only the top players, so the page never needs paging
export const LEADERBOARD_SIZE = 20;

// ---------- objects ----------

// Ranked by gamesWon, ties go to fewer gamesLost; the server decides, the frontend only shows it
export const leaderboardEntrySchema = z.object({
    rank: z.number().int().positive(),
    user: minimalUserSchema,
    gamesWon: z.number().int().nonnegative(),
    gamesLost: z.number().int().nonnegative(),
});

export const leaderboardSchema = z.array(leaderboardEntrySchema).max(LEADERBOARD_SIZE);

export type LeaderboardEntry = z.infer<typeof leaderboardEntrySchema>;
