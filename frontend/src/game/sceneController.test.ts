import { describe, expect, it, vi } from "vitest";
import type { GameUpdate, RunningMatchSnapshot } from "@pointblank/shared";
import type { GameScene } from "../canvas/scene";
import type { GameUpdateBatch } from "./GameState";
import { createSceneController } from "./sceneController";

const localPlayerId = "11111111-1111-4111-8111-111111111111";
const opponentId = "22222222-2222-4222-8222-222222222222";

const match: RunningMatchSnapshot = {
    status: "running",
    players: [localPlayerId, opponentId],
    maxRounds: 3,
    startingHp: 3,
    round: 1,
    roundWins: { [localPlayerId]: 0, [opponentId]: 0 },
    hp: { [localPlayerId]: 3, [opponentId]: 3 },
    turnId: localPlayerId,
    shellCounts: { live: 1, blank: 2 },
};

function deferred(): { promise: Promise<void>; resolve: () => void }
{
    let resolve = (): void => {};
    const promise = new Promise<void>((done) =>
    {
        resolve = done;
    });
    return { promise, resolve };
}

function fakeScene(overrides: Partial<GameScene> = {}): GameScene
{
    const done = (): Promise<void> => Promise.resolve();
    return {
        params: { fade: 0, handoff: 0, loadout: 0, aim: 0, settle: 0, hit: 0, roundEnd: 0 },
        dispose: vi.fn(),
        intro: vi.fn(done),
        showLoadout: vi.fn(done),
        passGun: vi.fn(done),
        aim: vi.fn(done),
        aimNow: vi.fn(),
        fire: vi.fn(done),
        hit: vi.fn(done),
        shot: vi.fn(done),
        roundEnd: vi.fn(done),
        setOpponentAway: vi.fn(),
        setOpponentName: vi.fn(),
        setHealth: vi.fn(),
        setUrgency: vi.fn(),
        sync: vi.fn(),
        ...overrides,
    };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function input(overrides: Partial<Parameters<ReturnType<typeof createSceneController>["update"]>[0]> = {})
{
    return {
        matchId: "match-1",
        match,
        matchEnded: false,
        updateLog: [] as readonly GameUpdateBatch[],
        syncRevision: 0,
        opponentAway: false,
        opponentName: "Dealer",
        turnEndsAt: null,
        localPlayerId,
        ...overrides,
    };
}

describe("scene controller animation state", () => {
    it("reports animating until every queued scene animation finishes", async () => {
        const intro = deferred();
        const passGun = deferred();
        const onAnimatingChange = vi.fn();
        const scene = fakeScene({
            intro: vi.fn(() => intro.promise),
            passGun: vi.fn(() => passGun.promise),
        });
        const controller = createSceneController({ scene, onResultReady: vi.fn(), onAnimatingChange });

        controller.update(input());
        expect(onAnimatingChange.mock.calls).toEqual([[true]]);

        intro.resolve();
        await flush();
        expect(onAnimatingChange.mock.calls).toEqual([[true]]);

        passGun.resolve();
        await flush();
        expect(onAnimatingChange.mock.calls).toEqual([[true], [false]]);

        controller.dispose();
    });

    it("locks again while a shot animation plays", async () => {
        const shot = deferred();
        const onAnimatingChange = vi.fn();
        const scene = fakeScene({ shot: vi.fn(() => shot.promise) });
        const controller = createSceneController({ scene, onResultReady: vi.fn(), onAnimatingChange });

        controller.update(input());
        await flush();
        expect(onAnimatingChange.mock.calls).toEqual([[true], [false]]);

        const batch: GameUpdateBatch = {
            matchId: "match-1",
            updates: [{ type: "shot_outcome", shooterId: localPlayerId, targetId: opponentId, shell: "live", targetHp: 2 }],
        };
        controller.update(input({ updateLog: [batch] }));
        expect(onAnimatingChange.mock.calls).toEqual([[true], [false], [true]]);

        shot.resolve();
        await flush();
        expect(onAnimatingChange.mock.calls).toEqual([[true], [false], [true], [false]]);

        controller.dispose();
    });
});

describe("scene controller update dispatch", () => {
    it("maps player ids to local/opponent sides for scene actions", () => {
        const scene = fakeScene();
        const controller = createSceneController({ scene, onResultReady: vi.fn() });
        const batch: GameUpdateBatch = {
            matchId: "match-1",
            updates: [
                { type: "loadout_announcement", shellCounts: { live: 1, blank: 2 } },
                { type: "turn_start", playerId: opponentId },
                { type: "turn_start", playerId: localPlayerId },
                { type: "shot_outcome", shooterId: localPlayerId, targetId: opponentId, shell: "live", targetHp: 2 },
                { type: "round_end", winnerId: opponentId },
            ],
        };

        controller.update(input());
        vi.mocked(scene.passGun).mockClear();
        controller.update(input({ updateLog: [batch] }));

        expect(scene.showLoadout).toHaveBeenCalledWith({ live: 1, blank: 2 });
        expect(scene.passGun).toHaveBeenNthCalledWith(1, "opponent");
        expect(scene.passGun).toHaveBeenNthCalledWith(2, "self");
        expect(scene.shot).toHaveBeenCalledWith("self", "opponent", "live");
        expect(scene.roundEnd).toHaveBeenCalledWith("opponent", false);

        controller.dispose();
    });

    it("waits for the final card before reporting a round_end + match_end result as ready", async () => {
        const card = deferred();
        const scene = fakeScene({ roundEnd: vi.fn(() => card.promise) });
        const onResultReady = vi.fn();
        const controller = createSceneController({ scene, onResultReady });
        const batch: GameUpdateBatch = {
            matchId: "match-1",
            updates: [
                { type: "round_end", winnerId: localPlayerId },
                {
                    type: "match_end",
                    result: { kind: "completed", winnerId: localPlayerId, roundWins: { [localPlayerId]: 2, [opponentId]: 1 } },
                },
            ],
        };

        controller.update(input());
        controller.update(input({ matchEnded: true, updateLog: [batch] }));

        expect(scene.roundEnd).toHaveBeenCalledWith("self", true);
        expect(onResultReady).not.toHaveBeenCalled();

        card.resolve();
        await flush();
        expect(onResultReady).toHaveBeenCalledTimes(1);

        controller.dispose();
    });

    it("reports ready immediately when matchEnded arrives without a final round_end", () => {
        const scene = fakeScene();
        const onResultReady = vi.fn();
        const controller = createSceneController({ scene, onResultReady });

        controller.update(input());
        controller.update(input({ matchEnded: true }));

        expect(scene.roundEnd).not.toHaveBeenCalled();
        expect(onResultReady).toHaveBeenCalledTimes(1);

        controller.dispose();
    });

    it("reports ready for a stand-in ended snapshot", () => {
        const scene = fakeScene();
        const onResultReady = vi.fn();
        const controller = createSceneController({ scene, onResultReady });

        controller.update(input({ match: null, matchEnded: true }));

        expect(onResultReady).toHaveBeenCalledTimes(1);

        controller.dispose();
    });

    it("resyncs the scene and replays updates when syncRevision changes", async () => {
        const scene = fakeScene();
        const controller = createSceneController({ scene, onResultReady: vi.fn() });
        const updates: GameUpdate[] = [{ type: "turn_start", playerId: opponentId }];
        const batch: GameUpdateBatch = { matchId: "match-1", updates };

        controller.update(input());
        await flush();
        controller.update(input({ syncRevision: 1, updateLog: [batch] }));

        expect(scene.sync).toHaveBeenCalledWith({ holder: "self", opponentAway: false });
        expect(scene.passGun).toHaveBeenLastCalledWith("opponent");

        controller.dispose();
    });

    it("cancels a previous match's pending result when switching matches", async () => {
        const card = deferred();
        const scene = fakeScene({ roundEnd: vi.fn(() => card.promise) });
        const onResultReady = vi.fn();
        const controller = createSceneController({ scene, onResultReady });
        const endingBatch: GameUpdateBatch = {
            matchId: "match-1",
            updates: [
                { type: "round_end", winnerId: localPlayerId },
                {
                    type: "match_end",
                    result: { kind: "completed", winnerId: localPlayerId, roundWins: { [localPlayerId]: 2, [opponentId]: 1 } },
                },
            ],
        };

        controller.update(input());
        controller.update(input({ matchEnded: true, updateLog: [endingBatch] }));
        expect(onResultReady).not.toHaveBeenCalled();

        controller.update(input({ matchId: "match-2", matchEnded: false, updateLog: [] }));
        card.resolve();
        await flush();
        expect(onResultReady).not.toHaveBeenCalled();

        controller.update(input({ matchId: "match-2", matchEnded: true, updateLog: [] }));
        expect(onResultReady).toHaveBeenCalledTimes(1);

        controller.dispose();
    });
});
