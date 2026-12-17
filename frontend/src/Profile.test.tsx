// @vitest-environment jsdom
import type { AuthUser, MatchEntry, PublicUser } from "@pointblank/shared";
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "./auth/AuthContext";
import { Profile } from "./pages/Profile";

const me: AuthUser = { id: "33333333-3333-4333-8333-333333333333", username: "alice", email: "alice@example.com" };
const alice: PublicUser = { id: me.id, username: "alice", avatarUrl: null, presence: { status: "ONLINE", lastOnline: null } };
const bob: PublicUser = { id: "44444444-4444-4444-8444-444444444444", username: "bob", avatarUrl: null, presence: { status: "ONLINE", lastOnline: null } };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const stats = (gamesWon: number, gamesLost: number) =>
{
    const numbers = { gamesWon, gamesLost, shotsFired: 0, playtime: 0, gamesPlayed: gamesWon + gamesLost, winLossRatio: 0, roundsPerMinute: 0 };
    const prefixed = (prefix: string) => Object.fromEntries(Object.entries(numbers).map(([key, value]) => [prefix + key, value]));
    return { userId: bob.id, ...numbers, ...prefixed("sp_"), ...prefixed("mp_") };
};

const match = (n: number, fields: Partial<MatchEntry>): MatchEntry => ({
    id: `${n}0000000-0000-4000-8000-000000000000`,
    player1Id: bob.id,
    player2Id: me.id,
    isBotMatch: false,
    status: "FINISHED",
    winnerId: null,
    startedAt: "2026-12-14T18:30:00.000Z",
    finishedAt: "2026-12-14T18:40:00.000Z",
    ...fields,
});

let bobStats = stats(0, 0);
let bobMatches: MatchEntry[] = [];
let friendsDown = false;

// Answers like the backend: a user is found by id or by username in any casing
const fetchMock = vi.fn(async (url: string) =>
{
    if (url.endsWith("/stats"))
        return json(bobStats);
    if (url.endsWith("/matches"))
        return json(bobMatches);
    if (url === "/api/friends" && friendsDown)
        return json({ message: "Friends are down" }, 500);
    if (url === "/api/friends")
        return json({ friends: [], incoming: [], outgoing: [], blocked: [] });
    const handle = url.replace("/api/users/", "");
    const user = [alice, bob].find(({ id, username }) => id === handle || username === handle.toLowerCase());
    return user === undefined ? json({ message: "Unknown user" }, 404) : json(user);
});

function Path()
{
    return <output>{useLocation().pathname}</output>;
}

function open(handle: string)
{
    render(
        <AuthContext value={{ user: me, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() }}>
            <MemoryRouter initialEntries={[`/profile/${handle}`]}>
                <Routes>
                    <Route path="/profile/:handle" element={<Profile />} />
                </Routes>
                <Path />
            </MemoryRouter>
        </AuthContext>,
    );
}

beforeEach(() =>
{
    fetchMock.mockClear();
    bobStats = stats(0, 0);
    bobMatches = [];
    friendsDown = false;
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() =>
{
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("profile URLs", () => {
    it.each([["username", "bob"], ["user id", bob.id], ["username in another casing", "Bob"]])(
        "opens a profile by %s and shows the username in the URL",
        async (_label, handle) => {
            open(handle);
            expect(await screen.findByRole("heading", { name: "bob" })).toBeTruthy();
            expect(await screen.findByRole("button", { name: "Add friend" })).toBeTruthy();
            expect(screen.getByRole("status").textContent).toBe("/profile/bob");
        },
    );

    it.each([["username", "alice"], ["user id", alice.id]])("recognises your own profile by %s", async (_label, handle) => {
        open(handle);
        expect(await screen.findByRole("button", { name: "Edit profile" })).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("/profile/alice");
        expect(fetchMock).not.toHaveBeenCalledWith("/api/friends");
    });

    it("shows the 404 page for an unknown username and keeps the URL", async () => {
        open("nobody");
        expect(await screen.findByText(/404|not found/i)).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("/profile/nobody");
    });
});

describe("match history and stats", () => {
    it("says so when the player has no matches", async () => {
        open("bob");
        expect(await screen.findByText("No matches yet")).toBeTruthy();
        expect(screen.getByText("Win rate").nextSibling?.textContent).toBe("—");
    });

    it("shows how each match ended for the profile owner", async () => {
        bobStats = stats(1, 2);
        bobMatches = [
            match(1, { winnerId: bob.id }),
            match(2, { player1Id: me.id, player2Id: bob.id, winnerId: me.id }),
            match(3, { player2Id: null, isBotMatch: true }),
            match(4, { player2Id: null, status: "ABORTED" }),
            match(5, { status: "IN_PROGRESS", finishedAt: null }),
        ];
        open("bob");
        await screen.findAllByText("alice");
        const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
        expect(rows).toEqual([
            expect.stringMatching(/WIN.*Other playeralice.*Bot matchNo/),
            expect.stringMatching(/LOSS.*Other playeralice.*Bot matchNo/),
            expect.stringMatching(/LOSS.*Other playerCPU.*Bot matchYes/),
            expect.stringMatching(/ABORTED.*Other playerDeleted user.*Bot matchNo/),
            expect.stringMatching(/IN PROGRESS.*Other playeralice.*Bot matchNo/),
        ]);
        expect(screen.getByText("Wins").nextSibling?.textContent).toBe("1");
        expect(screen.getByText("Losses").nextSibling?.textContent).toBe("2");
        expect(screen.getByText("Win rate").nextSibling?.textContent).toBe("33%");
    });
});

it("clears a failed friends refresh once the next one works", async () => {
    vi.useFakeTimers();
    friendsDown = true;
    open("bob");
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText("Friends are down")).toBeTruthy();

    friendsDown = false;
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(screen.queryByText("Friends are down")).toBeNull();
    expect(screen.getByRole("button", { name: "Add friend" })).toBeTruthy();
});
