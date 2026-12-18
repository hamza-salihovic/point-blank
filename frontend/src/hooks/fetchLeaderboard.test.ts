import { LEADERBOARD_SIZE, type LeaderboardEntry } from "@pointblank/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchLeaderboard } from "./fetchLeaderboard";

function entry(rank: number): LeaderboardEntry
{
    return {
        rank,
        user: { id: `00000000-0000-4000-8000-${String(rank).padStart(12, "0")}`, username: `player${rank}` },
        gamesWon: 100 - rank,
        gamesLost: rank,
    };
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("fetchLeaderboard (#144)", () => {
    it("returns the entries the server sends", async () => {
        const entries = [entry(1), entry(2)];
        vi.stubGlobal("fetch", vi.fn(async () => Response.json(entries)));

        await expect(fetchLeaderboard()).resolves.toEqual(entries);
        expect(fetch).toHaveBeenCalledWith("/api/leaderboard/mp");
    });

    it("names the status when the request fails", async () => {
        vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 404 })));

        await expect(fetchLeaderboard()).rejects.toThrow("Could not load the leaderboard (404)");
    });

    it("throws one readable sentence instead of a ZodError for a response that breaks the contract", async () => {
        const tooMany = Array.from({ length: LEADERBOARD_SIZE + 1 }, (_, i) => entry(i + 1));
        const negative = [{ ...entry(1), gamesLost: -1 }];
        const wrapped = { entries: [entry(1)] };

        for (const body of [tooMany, negative, wrapped])
        {
            vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));
            await expect(fetchLeaderboard()).rejects.toThrow("The server sent a leaderboard this page can't read");
        }
    });
});
