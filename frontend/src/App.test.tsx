// @vitest-environment jsdom
import type { AuthUser, GameUpdate } from "@pointblank/shared";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useReducer } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { AuthContext } from "./auth/AuthContext";
import { GameContext } from "./game/GameContext";
import { gameReducer, initialGameState } from "./game/GameState";
import { ChatContext } from "./chat/ChatContext";
import { initialChatState } from "./chat/ChatState";
import { ThemeProvider } from "./theme/ThemeProvider";

// jsdom has no matchMedia, which ThemeProvider reads on first render
if (typeof window.matchMedia !== "function")
{
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: (query: string) => ({
            matches: false,
            media: query,
            onchange: null,
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
        }),
    });
}

const MATCH_ID = "11111111-1111-4111-8111-111111111111";
const user: AuthUser = { id: "33333333-3333-4333-8333-333333333333", username: "alice", email: "alice@example.com" };
const terminated: GameUpdate = { type: "match_end", result: { kind: "terminated", reason: "server_error" } };

// The real app and reducer in a stand-in tab, with a button standing in for the server's game:updates
function StandInTab({ start }: { start: string })
{
    const [state, dispatch] = useReducer(gameReducer, initialGameState);
    return (
        <AuthContext value={{ user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() }}>
            <GameContext value={{ state, dispatch }}>
                <ChatContext value={{ state: initialChatState, dispatch: vi.fn(), challenge: vi.fn(), retryInvite: vi.fn() }}>
                    <ThemeProvider>
                        <MemoryRouter initialEntries={[start]}>
                            <App />
                        </MemoryRouter>
                    </ThemeProvider>
                    <button onClick={() => dispatch({ type: "game_updates", matchId: MATCH_ID, updates: [terminated], turn: null })}>
                        server sends the termination
                    </button>
                </ChatContext>
            </GameContext>
        </AuthContext>
    );
}

function receiveTermination()
{
    fireEvent.click(screen.getByText("server sends the termination"));
    expect(screen.getByText(/terminated due to a server error/i)).toBeTruthy();
    expect(screen.getByText(MATCH_ID, { exact: false })).toBeTruthy();
}

afterEach(cleanup);

describe("a stand-in's standalone match result (#118)", () => {
    it.each(["/lobby", "/", "/privacy", "/terms", "/profile/bob"])("shows the termination when it arrives on %s", (start) => {
        render(<StandInTab start={start} />);
        receiveTermination();
    });

    it("goes back to the lobby from the result's button", () => {
        render(<StandInTab start="/lobby" />);
        receiveTermination();
        fireEvent.click(screen.getByRole("button", { name: /lobby/i }));
        expect(screen.queryByText(/terminated due to a server error/i)).toBeNull();
        expect(screen.getByRole("button", { name: "Create" })).toBeTruthy();
    });

    it("goes back to the lobby from the header's Lobby link", () => {
        render(<StandInTab start="/lobby" />);
        receiveTermination();
        fireEvent.click(screen.getByRole("link", { name: "Lobby" }));
        expect(screen.queryByText(/terminated due to a server error/i)).toBeNull();
        expect(screen.getByRole("button", { name: "Create" })).toBeTruthy();
    });

    it("leaves the result when a link changes the page", () => {
        render(<StandInTab start="/lobby" />);
        receiveTermination();
        fireEvent.click(screen.getByRole("link", { name: "Terms of Service" }));
        expect(screen.queryByText(/terminated due to a server error/i)).toBeNull();
    });
});
