// @vitest-environment jsdom
import type { AuthUser, MatchEntry, PublicUser } from "@pointblank/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "./auth/AuthContext";
import { Profile } from "./pages/Profile";
import { socket } from "./socket/socket";
import { blockUser } from "./hooks/friends";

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
let profileDown = false;
let blocked = false;

const keyRequest = vi.fn<(method: string) => Promise<Response>>();

// Answers like the backend: a user is found by id or by username in any casing
const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
{
    if (url === `/api/friends/${bob.id}/block`)
    {
        blocked = true;
        return json({});
    }
    if (profileDown && url === "/api/users/bob")
        return json({ message: "Profile unavailable" }, 500);
    if (blocked && url === "/api/users/bob")
        return json({ ...bob, presence: { status: "OFFLINE", lastOnline: null } });
    if (url.startsWith("/api/users/me/api-keys"))
    {
        const method = init?.method ?? "GET";
        return keyRequest(url.endsWith("?create=only") ? `${method} create` : method);
    }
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
    profileDown = false;
    blocked = false;
    fetchMock.mockClear();
    keyRequest.mockReset().mockImplementation(async () => json({ createdAt: null }));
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

describe("profile presence", () => {
    it("shows an error when the initial profile lookup fails", async () => {
        profileDown = true;
        open("bob");
        expect(await screen.findByText("Profile unavailable")).toBeTruthy();
    });

    it("keeps the loaded profile when a reconnect refresh fails", async () => {
        open("bob");
        expect(await screen.findByText("Online")).toBeTruthy();
        profileDown = true;
        fetchMock.mockClear();
        await act(async () => {
            for (const listener of socket.listeners("connect"))
                Reflect.apply(listener, socket, []);
        });
        expect(fetchMock.mock.calls.some(([url]) => url === "/api/users/bob")).toBe(true);
        expect(screen.getByRole("heading", { name: "bob" })).toBeTruthy();
        expect(screen.queryByText("Profile unavailable")).toBeNull();
    });

    it("refreshes after blocking a non-friend without a socket event", async () => {
        open("bob");
        expect(await screen.findByText("Online")).toBeTruthy();
        await act(async () => blockUser(bob.id));
        expect(await screen.findByText("Offline")).toBeTruthy();
        expect(screen.queryByText(/Last online/)).toBeNull();
    });

    it("updates live, hides masked timestamps and refreshes on reconnect", async () => {
        open("bob");
        expect(await screen.findByText("Online")).toBeTruthy();
        const lastOnline = "2026-12-14T18:40:00.000Z";
        function update(status: "OFFLINE" | "IN_GAME", timestamp: string | null)
        {
            act(() => {
                for (const listener of socket.listeners("presence:update"))
                    Reflect.apply(listener, socket, [{ userId: bob.id, status, lastOnline: timestamp }]);
            });
        }

        update("IN_GAME", null);
        expect(screen.getByText("In a game")).toBeTruthy();
        update("OFFLINE", lastOnline);
        expect(screen.getByText(/Last online/).querySelector("time")?.dateTime).toBe(lastOnline);
        update("OFFLINE", null);
        expect(screen.getByText("Offline")).toBeTruthy();
        expect(screen.queryByText(/Last online/)).toBeNull();

        act(() => {
            for (const listener of socket.listeners("connect"))
                Reflect.apply(listener, socket, []);
        });
        expect(screen.queryByText("Online")).toBeNull();
        expect(await screen.findByText("Online")).toBeTruthy();
        cleanup();
        expect(socket.listeners("presence:update")).toHaveLength(0);
        expect(socket.listeners("connect")).toHaveLength(0);
    });
});

describe("profile API key", () => {
    const createdAt = "2026-12-14T18:30:00.000Z";
    const key = "a".repeat(43);
    const button = (name: string) => screen.getByRole("button", { name });

    it("does not display or request key information on another profile", async () => {
        open("bob");
        await screen.findByText("No matches yet");
        expect(screen.queryByRole("heading", { name: "API key" })).toBeNull();
        expect(keyRequest).not.toHaveBeenCalled();
    });

    it("creates a key, confirms copying and only shows the date on a fresh visit", async () => {
        const writeText = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal("navigator", { clipboard: { writeText } });
        keyRequest.mockResolvedValueOnce(json({ createdAt: null }))
            .mockResolvedValueOnce(json({ key }, 201))
            .mockResolvedValueOnce(json({ createdAt }));

        open("alice");
        fireEvent.click(await screen.findByRole("button", { name: "Create key" }));
        expect(screen.getByRole("link", { name: "public API" }).getAttribute("href")).toBe("/api/public/docs");
        expect(await screen.findByDisplayValue(key)).toBeTruthy();
        expect(screen.getByText(/won’t be shown again/)).toBeTruthy();
        fireEvent.click(button("Copy"));
        expect(await screen.findByText("Key copied.")).toBeTruthy();
        expect(writeText).toHaveBeenCalledWith(key);
        expect(screen.getByText("/profile/alice")).toBeTruthy();
        expect(JSON.stringify(localStorage)).not.toContain(key);

        cleanup();
        open("alice");
        await screen.findByRole("button", { name: "Replace key" });
        expect(screen.getByText(new Date(createdAt).toLocaleString()).getAttribute("datetime")).toBe(createdAt);
        expect(screen.queryByDisplayValue(key)).toBeNull();
        expect(keyRequest.mock.calls).toEqual([["GET"], ["POST create"], ["GET"]]);
    });

    it("shows the active key instead of replacing it when another tab created one first", async () => {
        const confirm = vi.fn();
        vi.stubGlobal("confirm", confirm);
        keyRequest.mockResolvedValueOnce(json({ createdAt: null }))
            .mockResolvedValueOnce(json({ message: "An API key is already active" }, 409))
            .mockResolvedValueOnce(json({ createdAt }));
        open("alice");
        fireEvent.click(await screen.findByRole("button", { name: "Create key" }));
        await screen.findByRole("button", { name: "Replace key" });
        expect(screen.getByText(/You already have an active key/).closest("[role=status]")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(confirm).not.toHaveBeenCalled();
        expect(keyRequest.mock.calls).toEqual([["GET"], ["POST create"], ["GET"]]);
    });

    it("drops the conflict notice when the key was revoked before the status check", async () => {
        keyRequest.mockResolvedValueOnce(json({ createdAt: null }))
            .mockResolvedValueOnce(json({ message: "An API key is already active" }, 409))
            .mockResolvedValueOnce(json({ createdAt: null }));
        open("alice");
        fireEvent.click(await screen.findByRole("button", { name: "Create key" }));
        await waitFor(() => expect(keyRequest).toHaveBeenCalledTimes(3));
        await screen.findByRole("button", { name: "Create key" });
        expect(screen.queryByText(/You already have an active key/)).toBeNull();
        expect(keyRequest.mock.calls).toEqual([["GET"], ["POST create"], ["GET"]]);
    });

    it("confirms replacement, keeps the key selectable if copying fails and can hide it", async () => {
        const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
        vi.stubGlobal("confirm", confirm);
        vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("Denied")) } });
        keyRequest.mockResolvedValueOnce(json({ createdAt }))
            .mockResolvedValueOnce(json({ key }, 201))
            .mockResolvedValueOnce(json({ createdAt }));
        open("alice");
        fireEvent.click(await screen.findByRole("button", { name: "Replace key" }));
        expect(keyRequest.mock.calls).toEqual([["GET"]]);
        fireEvent.click(button("Replace key"));
        fireEvent.click(await screen.findByRole("button", { name: "Copy" }));
        expect((await screen.findByRole("alert")).textContent).toContain("copy it manually");
        const input = screen.getByDisplayValue<HTMLInputElement>(key);
        expect(input.readOnly).toBe(true);
        input.select();
        expect(input.selectionEnd).toBe(key.length);
        fireEvent.click(button("Hide key"));
        await screen.findByRole("button", { name: "Revoke" });
        expect(screen.queryByDisplayValue(key)).toBeNull();
        expect(keyRequest.mock.calls).toEqual([["GET"], ["POST"], ["GET"]]);
    });

    it("asks before revoking and disables both actions until the request completes", async () => {
        vi.stubGlobal("confirm", vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true));
        let finish!: (response: Response) => void;
        const pending = new Promise<Response>((resolve) => { finish = resolve; });
        keyRequest.mockResolvedValueOnce(json({ createdAt })).mockReturnValueOnce(pending);
        open("alice");
        fireEvent.click(await screen.findByRole("button", { name: "Revoke" }));
        expect(keyRequest.mock.calls).toEqual([["GET"]]);
        fireEvent.click(button("Revoke"));
        expect(button("Revoke").hasAttribute("disabled")).toBe(true);
        expect(button("Replace key").hasAttribute("disabled")).toBe(true);
        finish(new Response(null, { status: 204 }));
        await screen.findByRole("button", { name: "Create key" });
        expect(keyRequest.mock.calls).toEqual([["GET"], ["DELETE"]]);
    });

    it("checks status again after a lost response so a retry cannot silently replace a key", async () => {
        keyRequest.mockResolvedValueOnce(json({}, 500))
            .mockResolvedValueOnce(json({ createdAt: null }))
            .mockRejectedValueOnce(new Error("Offline"))
            .mockResolvedValueOnce(json({ createdAt }));
        open("alice");
        expect((await screen.findByRole("alert")).textContent).toContain("Could not load");
        expect(screen.queryByRole("button", { name: "Create key" })).toBeNull();
        fireEvent.click(button("Check key status"));
        fireEvent.click(await screen.findByRole("button", { name: "Create key" }));
        expect((await screen.findByRole("alert")).textContent).toContain("Could not confirm");
        fireEvent.click(button("Check key status"));
        await screen.findByRole("button", { name: "Replace key" });
        expect(keyRequest.mock.calls).toEqual([["GET"], ["GET"], ["POST create"], ["GET"]]);
    });
});
