// @vitest-environment jsdom
import { BOT_DIFFICULTIES, type AuthUser, type serverEvents } from "@pointblank/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { AuthContext } from "./auth/AuthContext";
import { ChatProvider } from "./chat/ChatProvider";
import { GameProvider } from "./game/GameProvider";
import { socket } from "./socket/socket";
import { SocketProvider } from "./socket/SocketProvider";
import { ThemeProvider } from "./theme/ThemeProvider";

const user: AuthUser = { id: "33333333-3333-4333-8333-333333333333", username: "alice", email: "alice@example.com" };
const matchId = "11111111-1111-4111-8111-111111111111";
const roomId = "bot-012345abcdef";

function Location()
{
    return <output data-testid="path">{useLocation().pathname}</output>;
}

// Use the app's actual listeners, including both providers' connect handlers.
function receive(event: keyof typeof serverEvents | "connect", payload?: unknown)
{
    const listeners = socket.listeners(event);
    expect(listeners.length, `No listener for ${event}`).toBeGreaterThan(0);
    for (const listener of listeners)
        Reflect.apply(listener, socket, [payload]);
}

function expectOnlyHumanProfiles()
{
    const urls = vi.mocked(fetch).mock.calls.map(([url]) => url);
    expect(new Set(urls)).toEqual(new Set([`/api/users/${user.id}`]));
}

beforeEach(() => {
    vi.spyOn(socket, "connect").mockReturnValue(socket);
    vi.spyOn(socket, "disconnect").mockReturnValue(socket);
    vi.spyOn(socket, "emit").mockReturnValue(socket);
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    // The header already shows "alice", so use a distinct profile name to check the HUD.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ id: user.id, username: "alice_new", avatarUrl: null, presence: { status: "OFFLINE", lastOnline: null } })));
    render(
        <ThemeProvider>
            <AuthContext value={{ user, loading: false, login: vi.fn(), register: vi.fn(), logout: vi.fn(), updateProfile: vi.fn() }}>
                <SocketProvider>
                    <GameProvider>
                        <ChatProvider>
                            <MemoryRouter initialEntries={["/lobby"]}>
                                <App />
                                <Location />
                            </MemoryRouter>
                        </ChatProvider>
                    </GameProvider>
                </SocketProvider>
            </AuthContext>
        </ThemeProvider>,
    );
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe("CPU matches", () => {
    it("starts Normal without a room name, blocks duplicate starts and allows retry after refusal", () => {
        const select = screen.getByRole<HTMLSelectElement>("combobox", { name: "CPU difficulty" });
        const play = screen.getByRole<HTMLButtonElement>("button", { name: "Play vs CPU" });
        const create = screen.getByRole<HTMLButtonElement>("button", { name: "Create" });
        const join = screen.getByRole<HTMLButtonElement>("button", { name: "Join" });
        expect(select.disabled).toBe(true);
        expect(play.disabled).toBe(true);
        act(() => receive("connect"));
        expect(Array.from(select.options, option => option.value)).toEqual(BOT_DIFFICULTIES);
        expect(select.value).toBe("normal");

        fireEvent.click(create);
        expect(screen.getByRole("alert")).toBeTruthy();
        fireEvent.click(play);
        expect(screen.queryByRole("alert")).toBeNull();
        for (const control of [select, play, create, join])
            expect(control.disabled).toBe(true);
        fireEvent.click(play);
        expect(vi.mocked(socket.emit).mock.calls).toEqual([["lobby:play_bot", { difficulty: "normal" }]]);

        act(() => receive("lobby:error", { message: "You are already in a room" }));
        expect(screen.getByRole("alert").textContent).toBe("You are already in a room");
        expect(play.disabled).toBe(false);
        expect(select.disabled).toBe(false);
        fireEvent.change(select, { target: { value: "hard" } });
        fireEvent.click(play);
        expect(socket.emit).toHaveBeenLastCalledWith("lobby:play_bot", { difficulty: "hard" });
    });

    it.each([
        ["clueless", "CPU (Clueless)"],
        ["easy", "CPU (Easy)"],
        ["normal", "CPU (Normal)"],
        ["hard", "CPU (Hard)"],
        ["gambler", "CPU (Gambler)"],
    ])("starts a match with the selected %s preset", (difficulty, label) => {
        act(() => receive("connect"));
        const select = screen.getByRole("combobox", { name: "CPU difficulty" });
        fireEvent.change(select, { target: { value: difficulty } });
        expect(screen.getByRole("option", { name: label, selected: true })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Play vs CPU" }));
        expect(vi.mocked(socket.emit).mock.calls).toEqual([["lobby:play_bot", { difficulty }]]);
    });

    it("receives the opening batch in the lobby even when the CPU goes first", async () => {
        act(() => receive("connect"));
        fireEvent.click(screen.getByRole("button", { name: "Play vs CPU" }));
        const players = [user.id, "bot:normal"];
        act(() => {
            receive("lobby:room_created", { roomId });
            receive("lobby:room_updated", { roomId, players });
            receive("game:updates", {
                matchId, turn: 1, turnRemainingMs: 50_000, timedOut: false,
                updates: [
                    { type: "match_start", players, maxRounds: 3 },
                    { type: "round_start", round: 1, hp: { [user.id]: 3, "bot:normal": 3 } },
                    { type: "loadout_announcement", shellCounts: { live: 1, blank: 1 } },
                    { type: "turn_start", playerId: "bot:normal" },
                ],
            });
        });
        expect(await screen.findByText("CPU (Normal)'s turn")).toBeTruthy();
        expect(screen.getByTestId("path").textContent).toBe(`/play/${roomId}`);
        expect(screen.getByText("Round 1 · best of 3")).toBeTruthy();
        expect(await screen.findByText("alice_new")).toBeTruthy();

        fireEvent.click(screen.getByRole("link", { name: "Lobby" }));
        expect(await screen.findByRole("link", { name: "Back to your match" })).toBeTruthy();
        expect(screen.getByText("CPU (Normal)")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Play vs CPU" })).toBeNull();
        expectOnlyHumanProfiles();
    });

    it("restores CPU (Hard) from a running snapshot alone", async () => {
        act(() => {
            receive("connect");
            receive("game:snapshot", {
                roomId, matchId, turn: 1, turnRemainingMs: 12_000,
                snapshot: {
                    status: "running", players: [user.id, "bot:hard"], maxRounds: 3, round: 1,
                    startingHp: 3, hp: { [user.id]: 3, "bot:hard": 3 }, roundWins: { [user.id]: 0, "bot:hard": 0 },
                    turnId: user.id, shellCounts: { live: 1, blank: 1 },
                },
            });
        });
        expect(await screen.findByText("Your turn")).toBeTruthy();
        expect(screen.getByText("CPU (Hard)")).toBeTruthy();
        expectOnlyHumanProfiles();
    });
});
