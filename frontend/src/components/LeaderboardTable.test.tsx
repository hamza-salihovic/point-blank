// @vitest-environment jsdom
import type { LeaderboardEntry } from "@pointblank/shared";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { LeaderboardTable } from "./LeaderboardTable";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const entries: LeaderboardEntry[] = [
    { rank: 1, user: { id: BOB, username: "bob" }, gamesWon: 7, gamesLost: 1 },
    { rank: 2, user: { id: ALICE, username: "alice" }, gamesWon: 7, gamesLost: 3 },
];

function renderTable(myId: string | null)
{
    render(
        <MemoryRouter>
            <LeaderboardTable entries={entries} myId={myId} />
        </MemoryRouter>,
    );
    // The first row holds the column headers
    return (screen.getAllByRole("row").slice(1));
}

afterEach(cleanup);

describe("LeaderboardTable (#144)", () => {
    it("shows the entries in the server's order with rank, wins and losses", () => {
        const rows = renderTable(null);

        expect(screen.getByRole("table", { name: /top players by wins/i })).toBeTruthy();
        expect(screen.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Rank", "Player", "Wins", "Losses"]);
        expect(rows.map((row) => within(row).getAllByRole("cell").map((td) => td.textContent))).toEqual([
            ["1", "bob", "7", "1"],
            ["2", "alice", "7", "3"],
        ]);
    });

    it("marks only my own row, in words as well as colour", () => {
        const rows = renderTable(ALICE);

        expect(rows[1].textContent).toContain("alice (you)");
        expect(rows[1].className).toContain("bg-surface-2");
        expect(rows[0].textContent).not.toContain("(you)");
        expect(rows[0].className).not.toContain("bg-surface-2");
    });

    it("marks no row when I'm not on the board", () => {
        renderTable("33333333-3333-4333-8333-333333333333");

        expect(screen.queryByText("(you)", { exact: false })).toBeNull();
    });

    it("links each name, and only the name, to the profile", () => {
        renderTable(ALICE);

        expect(screen.getByRole("link", { name: "bob" }).getAttribute("href")).toBe(`/profile/${BOB}`);
        expect(screen.getByRole("link", { name: "alice" }).getAttribute("href")).toBe(`/profile/${ALICE}`);
        expect(screen.getAllByRole("link")).toHaveLength(2);
    });
});
