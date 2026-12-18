// @vitest-environment jsdom
import { getBotDisplayName, makeBotId, type AuthUser } from "@pointblank/shared";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthContext } from "../auth/AuthContext";
import { ChatContext } from "../chat/ChatContext";
import { initialChatState } from "../chat/ChatState";
import { GameContext } from "../game/GameContext";
import { initialGameState } from "../game/GameState";
import { Lobby } from "./Lobby";

const user: AuthUser = { id: "11111111-1111-4111-8111-111111111111", username: "alice", email: "alice@example.com" };
const BOB = "22222222-2222-4222-8222-222222222222";

function renderRoom(roomPlayers: string[])
{
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: BOB, username: "bob", avatarUrl: null, presence: { status: "ONLINE", lastOnline: null } })));
    render(
        <AuthContext value={{ user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() }}>
            <GameContext value={{ state: { ...initialGameState, roomId: "room-1", roomPlayers }, dispatch: vi.fn() }}>
                <MemoryRouter initialEntries={["/lobby"]}>
                    <ChatContext value={{ state: initialChatState, dispatch: vi.fn(), challenge: vi.fn(), retryInvite: vi.fn() }}>
                        <Lobby />
                    </ChatContext>
                </MemoryRouter>
            </GameContext>
        </AuthContext>,
    );
}

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

describe("Lobby room players (#144)", () => {
    it("links each human player's name to their profile, without the (you) mark", async () => {
        renderRoom([user.id, BOB]);

        const bob = await screen.findByRole("link", { name: "bob" });
        expect(bob.getAttribute("href")).toBe(`/profile/${BOB}`);
        expect(screen.getByRole("link", { name: "alice" }).getAttribute("href")).toBe(`/profile/${user.id}`);
        expect(screen.getByText("(you)").closest("a")).toBeNull();
    });

    it("shows a CPU's name without a link, since it has no profile", () => {
        const cpu = makeBotId("hard");
        renderRoom([user.id, cpu]);

        expect(screen.getByText(getBotDisplayName(cpu)).closest("a")).toBeNull();
        expect(screen.getAllByRole("link", { name: /alice|cpu/i }).map((a) => a.textContent)).toEqual(["alice"]);
    });
});
