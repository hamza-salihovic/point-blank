// @vitest-environment jsdom
import type { Achievement, AuthUser, UserExtendedStats } from "@pointblank/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "../auth/AuthContext";
import { Achievements } from "./Achievements";

const user: AuthUser = { id: "11111111-1111-4111-8111-111111111111", username: "alice", email: "alice@example.com" };
const achievements: Achievement[] = [
    { name: "My first win!", unlocked: true, requirement: { stat: "gamesWon", value: 0, operation: "greater" } },
    { name: "Starting to get the hang of this", unlocked: false, requirement: { stat: "gamesWon", value: 9, operation: "greater" } },
    { name: "This is kinda fun~", unlocked: false, requirement: { stat: "playtime", value: 3600, operation: "greater" } },
];

const zeroStats = { gamesWon: 0, gamesLost: 0, shotsFired: 0, playtime: 0, gamesPlayed: 0, winLossRatio: 0, roundsPerMinute: 0 };

function stats(gamesWon: number, playtime = 0): UserExtendedStats
{
    return {
        userId: user.id,
        ...zeroStats,
        gamesWon,
        gamesPlayed: gamesWon,
        playtime,
        sp_gamesWon: 0, sp_gamesLost: 0, sp_shotsFired: 0, sp_playtime: 0, sp_gamesPlayed: 0, sp_winLossRatio: 0, sp_roundsPerMinute: 0,
        mp_gamesWon: 0, mp_gamesLost: 0, mp_shotsFired: 0, mp_playtime: 0, mp_gamesPlayed: 0, mp_winLossRatio: 0, mp_roundsPerMinute: 0,
    };
}

const authValue = { user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() };

function page(account: AuthUser = user)
{
    return (
        <AuthContext value={{ ...authValue, user: account }}>
            <MemoryRouter initialEntries={["/achievements"]}>
                <Achievements />
            </MemoryRouter>
        </AuthContext>
    );
}

function renderRaw(fetchMock: (url: string) => Promise<Response>)
{
    vi.stubGlobal("fetch", vi.fn(fetchMock));
    return render(page());
}

function renderPage(achievementsResponse: () => Response, statsResponse: () => Response = () => new Response(null, { status: 500 }))
{
    return renderRaw(async (url) => url.endsWith("/stats") ? statsResponse() : achievementsResponse());
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("Achievements page", () => {
    it("groups achievements by stat, orders them into tiers, and shows progress", async () => {
        renderPage(() => Response.json(achievements), () => Response.json(stats(3)));

        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1, name: "Achievements" })).toBeTruthy();
        const headings = screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent);
        expect(headings).toEqual(["Playtime", "Wins"]);

        const playtime = screen.getByRole("region", { name: "Playtime" });
        expect(within(playtime).getByText("Playtime: at least 1h 1s")).toBeTruthy();
        expect(within(playtime).getByText("0s / 1h 1s")).toBeTruthy();

        const wins = screen.getByRole("region", { name: "Wins" });
        const rows = within(wins).getAllByRole("listitem").map((row) => row.textContent);
        expect(rows).toEqual([
            expect.stringMatching(/^1.*Wins: at least 1/),
            expect.stringMatching(/^2.*Wins: at least 10/),
        ]);
        expect(within(wins).getByText("Unlocked")).toBeTruthy();
        expect(within(wins).getByText("Locked")).toBeTruthy();
        expect(within(wins).getByText("3 / 10")).toBeTruthy();
        expect(screen.getByRole("progressbar", { name: "Wins progress" }).getAttribute("aria-valuenow")).toBe("30");
        expect(screen.getByRole("progressbar", { name: "Overall achievement progress" }).getAttribute("aria-valuenow")).toBe("33");
        expect(document.title).toBe("Achievements · Point Blank");
    });

    it("still lists achievements when stats are unavailable", async () => {
        renderPage(() => Response.json(achievements));

        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.queryAllByRole("progressbar").length).toBe(1);
        expect(screen.getByRole("region", { name: "Wins" }).textContent).toContain("1 of 2 unlocked");
    });

    it("collects teapot achievements into their own section instead of stat groups", async () => {
        renderPage(() => Response.json([
            { name: "I'm a teapot!", unlocked: true, requirement: { stat: "gamesWon", value: 417, operation: "greater" } },
            { name: "We are teapots!", unlocked: false, requirement: { stat: "gamesPlayed", value: 417, operation: "greater" } },
        ]), () => Response.json(stats(418)));

        const teapots = await screen.findByRole("region", { name: "Teapot collection" });
        expect(within(teapots).getByRole("heading", { level: 2, name: "Teapot collection" })).toBeTruthy();
        expect(within(teapots).getByText("1 of 2 collected")).toBeTruthy();
        expect(within(teapots).getByText("I'm a teapot!").closest("li")?.textContent).toContain("Collected");
        expect(within(teapots).getByText("Wins: at least 418")).toBeTruthy();
        expect(within(teapots).getByText("We are teapots!").closest("li")?.textContent).toContain("Missing");
        expect(screen.getByRole("progressbar", { name: "Teapot collection progress" }).getAttribute("aria-valuenow")).toBe("50");
        expect(screen.queryByRole("region", { name: "Wins" })).toBeNull();
        expect(screen.queryByRole("region", { name: "Games played" })).toBeNull();
    });

    it("shows the server's failure as an alert", async () => {
        renderPage(() => new Response(null, { status: 404 }));

        expect((await screen.findByRole("alert")).textContent).toContain("Could not load the achievements (404)");
    });

    it("shows one sentence for an answer it can't read", async () => {
        renderPage(() => Response.json([{ name: 1 }]));

        expect((await screen.findByRole("alert")).textContent).toContain("The server sent achievements this page can't read");
    });

    it("shows the list while stats are still pending", async () => {
        renderRaw(async (url) =>
            url.endsWith("/stats") ? new Promise<Response>(() => {}) : Response.json(achievements));

        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.queryByText("Loading achievements…")).toBeNull();
    });

    it("keeps the list when stats return unreadable JSON", async () => {
        renderPage(() => Response.json(achievements), () => new Response("not json", { status: 200 }));

        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows the exact playtime target and keeps a locked tier under 100%", async () => {
        renderPage(
            () => Response.json([
                { name: "This is kinda fun~", unlocked: false, requirement: { stat: "playtime", value: 3600, operation: "greater" } },
            ]),
            () => Response.json(stats(0, 3600)),
        );

        const playtime = await screen.findByRole("region", { name: "Playtime" });
        expect(within(playtime).getByText("Playtime: at least 1h 1s")).toBeTruthy();
        expect(within(playtime).getByText("1h / 1h 1s")).toBeTruthy();
        expect(screen.getByRole("progressbar", { name: "Playtime progress" }).getAttribute("aria-valuenow")).toBe("99");
    });

    it("clears an old error when the account changes", async () => {
        let fail = true;
        vi.stubGlobal("fetch", vi.fn(async (url: string) => {
            if (url.endsWith("/stats"))
                return Response.json(stats(0));
            return fail ? new Response(null, { status: 500 }) : Response.json(achievements);
        }));
        const { rerender } = render(page());

        expect((await screen.findByRole("alert")).textContent).toContain("Could not load the achievements (500)");
        fail = false;
        rerender(page({ ...user, id: "22222222-2222-4222-8222-222222222222", username: "bob" }));
        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        // Returning to the account that failed earlier must not bring its old error back
        rerender(page());
        expect(await screen.findByText("1 of 3 unlocked.")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
    });
});
