import { leaderboardSchema, type LeaderboardEntry } from "@pointblank/shared";

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]>
{
    const response = await fetch("/api/leaderboard/mp");
    if (!response.ok)
        throw new Error(`Could not load the leaderboard (${response.status})`);
    // parse() would throw a ZodError, whose message is a JSON dump: the page shows the message, so give it a sentence
    const result = leaderboardSchema.safeParse(await response.json());
    if (!result.success)
        throw new Error("The server sent a leaderboard this page can't read");
    return (result.data);
}
