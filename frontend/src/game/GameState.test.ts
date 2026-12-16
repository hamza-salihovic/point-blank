import type { GameUpdate, RunningMatchSnapshot } from "@pointblank/shared";
import { describe, expect, it } from "vitest";
import { gameReducer, initialGameState } from "./GameState";

const M1 = "11111111-1111-4111-8111-111111111111";
const M2 = "22222222-2222-4222-8222-222222222222";

const start: GameUpdate = { type: "match_start", players: ["alice", "bob"], maxRounds: 3 };
const terminated: GameUpdate = { type: "match_end", result: { kind: "terminated", reason: "server_error" } };
const running: RunningMatchSnapshot = {
    status: "running", players: ["alice", "bob"], maxRounds: 3, startingHp: 3, round: 1,
    roundWins: { alice: 0, bob: 0 }, hp: { alice: 3, bob: 3 }, turnId: "alice", shellCounts: { live: 2, blank: 1 },
};
const standaloneResult = gameReducer(initialGameState, { type: "game_updates", matchId: M1, updates: [terminated], turn: null });

describe("gameReducer: a match_end without a match (#118)", () => {
    it("shows a stand-in's standalone termination", () => {
        const waiting = { ...initialGameState, awaitingSnapshot: true };
        const next = gameReducer(waiting, { type: "game_updates", matchId: M1, updates: [terminated], turn: null });

        expect(next.matchEnded).toEqual({ matchId: M1, result: { kind: "terminated", reason: "server_error" } });
        expect(next.matchId).toBe(M1);
        expect(next.match).toBeNull();
        expect(next.awaitingSnapshot).toBe(false);
    });

    it("ignores another match's end during play", ()=> {
        const playing = gameReducer(initialGameState, { type: "game_updates", matchId: M1, updates: [start], turn: 1 });
        const next = gameReducer(playing, { type: "game_updates", matchId: M2, updates: [terminated], turn: null });

        expect(next.matchEnded).toBeNull();
        expect(next.matchId).toBe(M1);
        expect(next.turn).toBe(1);
    });

    it("keeps a shown result when another match ends", () => {
        const next = gameReducer(standaloneResult, { type: "game_updates", matchId: M2, updates: [terminated], turn: null });

        expect(next.matchEnded?.matchId).toBe(M1);
    });

    it("still restores the running game from a takeover snapshot", () => {
        const waiting = { ...initialGameState, awaitingSnapshot: true };
        const next = gameReducer(waiting, { type: "snapshot", matchId: M1, roomId: "room-1", snapshot: running, turn: 4 });

        expect(next.match).toEqual(running);
        expect(next.matchEnded).toBeNull();
        expect(next.turn).toBe(4);
    });

    it("goes back to the empty state from the result's Lobby button", () => {
        expect(gameReducer(standaloneResult, { type: "room_left" })).toEqual(initialGameState);
    });
});

describe("gameReducer: a match_end after a reconnect (#118)", () => {
    it("keeps the result when the snapshot timeout fires afterwards", () => {
        const playing = gameReducer(initialGameState, { type: "game_updates", matchId: M1, updates: [start], turn: 1 });
        const dropped = gameReducer(playing, { type: "connection_lost" });
        const ended = gameReducer(dropped, { type: "game_updates", matchId: M1, updates: [terminated], turn: null });
        const next = gameReducer(ended, { type: "snapshot_timeout" });

        expect(next.matchEnded?.matchId).toBe(M1);
        expect(next.error).toBeNull();
    });
});

describe("gameReducer: batch log and turn tracking", () => {
    it("records a match_start batch with its turn, deadline, and timeout flag", () => {
        const next = gameReducer(initialGameState, {
            type: "game_updates",
            matchId: M1,
            updates: [start],
            turn: 1,
            turnEndsAt: 1_000,
            timedOut: true,
        });

        expect(next.updateLog).toEqual([{ matchId: M1, updates: [start] }]);
        expect(next.turn).toBe(1);
        expect(next.turnEndsAt).toBe(1_000);
        expect(next.timedOut).toBe(true);
        expect(next.syncRevision).toBe(0);
    });

    it("appends later batches and updates the turn deadline and timeout flag", () => {
        const playing = gameReducer(initialGameState, {
            type: "game_updates",
            matchId: M1,
            updates: [start],
            turn: 1,
            turnEndsAt: 1_000,
        });
        const shot: GameUpdate = {
            type: "shot_outcome",
            shooterId: "alice",
            targetId: "bob",
            shell: "live",
            targetHp: 2,
        };
        const next = gameReducer(playing, {
            type: "game_updates",
            matchId: M1,
            updates: [shot],
            turn: 2,
            turnEndsAt: 2_000,
            timedOut: true,
        });

        expect(next.updateLog).toHaveLength(2);
        expect(next.updateLog[1]).toEqual({ matchId: M1, updates: [shot] });
        expect(next.turn).toBe(2);
        expect(next.turnEndsAt).toBe(2_000);
        expect(next.timedOut).toBe(true);
    });

    it("keeps the existing deadline when a batch omits it", () => {
        const playing = gameReducer(initialGameState, {
            type: "game_updates",
            matchId: M1,
            updates: [start],
            turn: 1,
            turnEndsAt: 1_000,
        });
        const next = gameReducer(playing, {
            type: "game_updates",
            matchId: M1,
            updates: [],
            turn: 1,
        });

        expect(next.turnEndsAt).toBe(1_000);
        expect(next.timedOut).toBe(false);
    });

    it("resets the update log and bumps syncRevision on a snapshot", () => {
        const playing = gameReducer(initialGameState, { type: "game_updates", matchId: M1, updates: [start], turn: 1 });
        const next = gameReducer(playing, {
            type: "snapshot",
            matchId: M1,
            roomId: "room-1",
            snapshot: running,
            turn: 4,
            turnEndsAt: 5_000,
        });

        expect(next.updateLog).toEqual([]);
        expect(next.syncRevision).toBe(playing.syncRevision + 1);
        expect(next.turn).toBe(4);
        expect(next.turnEndsAt).toBe(5_000);
        expect(next.timedOut).toBe(false);
    });

    it("ignores an orphan batch when no match is active", () => {
        const waiting = { ...initialGameState, awaitingSnapshot: true };
        const next = gameReducer(waiting, {
            type: "game_updates",
            matchId: M1,
            updates: [{ type: "loadout_announcement", shellCounts: { live: 1, blank: 1 } }],
            turn: 7,
            turnEndsAt: 9_000,
            timedOut: true,
        });

        expect(next).toEqual(waiting);
    });
});

describe("gameReducer: a Lobby request after a match (#127 review)", () => {
    it("drops a lone result so the Lobby's answer is visible", () => {
        expect(gameReducer(standaloneResult, { type: "lobby_request" })).toEqual({ ...initialGameState, pending: true });
    });

    it("keeps a running match", () => {
        const playing = gameReducer(initialGameState, { type: "game_updates", matchId: M1, updates: [start], turn: 1 });
        const next = gameReducer(playing, { type: "lobby_request" });

        expect(next.match).toBe(playing.match);
        expect(next.pending).toBe(true);
    });
});
