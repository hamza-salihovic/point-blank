// @vitest-environment jsdom
import type { AuthUser, LeaderboardEntry } from "@pointblank/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "../auth/AuthContext";
import { Leaderboard } from "./Leaderboard";

const user: AuthUser = { id: "11111111-1111-4111-8111-111111111111", username: "alice", email: "alice@example.com" };
const entries: LeaderboardEntry[] = [
    { rank: 1, user: { id: "22222222-2222-4222-8222-222222222222", username: "bob" }, gamesWon: 5, gamesLost: 0 },
    { rank: 2, user: { id: user.id, username: user.username }, gamesWon: 2, gamesLost: 4 },
];

function renderPage(response: () => Response)
{
    vi.stubGlobal("fetch", vi.fn(async () => response()));
    render(
        <AuthContext value={{ user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() }}>
            <MemoryRouter initialEntries={["/leaderboard"]}>
                <Leaderboard />
            </MemoryRouter>
        </AuthContext>,
    );
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("Leaderboard page (#144)", () => {
    it("shows the loading line, then the table with my row marked", async () => {
        renderPage(() => Response.json(entries));

        expect(screen.getByText("Loading the leaderboard...")).toBeTruthy();
        expect(await screen.findByRole("table")).toBeTruthy();
        expect(screen.queryByText("Loading the leaderboard...")).toBeNull();
        expect(screen.getByRole("heading", { level: 1, name: "Leaderboard" })).toBeTruthy();
        expect(screen.getByText("(you)", { exact: false }).closest("tr")?.textContent).toContain("alice");
        expect(document.title).toBe("Leaderboard · Point Blank");
    });

    it("shows the server's failure as an alert, as long as the endpoint is missing", async () => {
        renderPage(() => new Response(null, { status: 404 }));

        expect((await screen.findByRole("alert")).textContent).toContain("Could not load the leaderboard (404)");
        expect(screen.queryByRole("table")).toBeNull();
    });

    it("shows one sentence, not a ZodError, for an answer it can't read", async () => {
        renderPage(() => Response.json([{ rank: 0 }]));

        expect((await screen.findByRole("alert")).textContent).toContain("The server sent a leaderboard this page can't read");
    });

    it("points to the lobby when nobody has played a ranked match yet", async () => {
        renderPage(() => Response.json([]));

        expect(await screen.findByText("No ranked matches yet")).toBeTruthy();
        expect(screen.getByRole("link", { name: "Go to the lobby" }).getAttribute("href")).toBe("/lobby");
        expect(screen.queryByRole("table")).toBeNull();
    });
});
