import type { PlayerId, RunningMatchSnapshot } from "@pointblank/shared";
import type { GameScene, Side } from "../canvas/scene";
import type { GameUpdateBatch } from "./GameState";

const URGENT_TURN_MS = 10_000;
const URGENCY_UPDATE_MS = 250;

type SceneInput = {
    matchId: string | null;
    match: RunningMatchSnapshot | null;
    matchEnded: boolean;
    updateLog: readonly GameUpdateBatch[];
    syncRevision: number;
    opponentAway: boolean;
    opponentName: string;
    turnEndsAt: number | null;
    localPlayerId: string;
};

export type SceneController = {
    update(input: SceneInput): void;
    dispose(): void;
};

const sideOf = (playerId: PlayerId, localPlayerId: string): Side =>
    playerId === localPlayerId ? "self" : "opponent";

const turnUrgency = (deadline: number | null, now: number): number =>
    deadline === null ? 0 : 1 - Math.min(1, Math.max(0, (deadline - now) / URGENT_TURN_MS));

type SceneControllerOptions = {
    scene: GameScene;
    onResultReady: () => void;
    onAnimatingChange?: (animating: boolean) => void;
};

export function createSceneController({ scene, onResultReady, onAnimatingChange }: SceneControllerOptions): SceneController
{
    let disposed = false;
    let started = false;
    let pendingAnimations = 0;
    let animatingNotified = false;
    let currentMatchId: string | null = null;
    let processed = 0;
    let syncRevisionSeen = 0;
    let lastAway = false;
    let lastName: string | null = null;
    let healthSeen: number | null = null;
    let deadlineSeen: number | null = null;
    let urgencyTimer: ReturnType<typeof setInterval> | null = null;
    let resultReady = false;
    let resultToken = 0;
    let finalCardPending = false;

    const warn = (action: string, error: unknown): void => {
        // eslint-disable-next-line no-console -- scene failures need a visible diagnostic
        console.warn(`3D scene ${action} failed`, error);
    };

    const notifyAnimating = (): void => {
        if (disposed)
            return;
        const animating = pendingAnimations > 0;
        if (animating === animatingNotified)
            return;
        animatingNotified = animating;
        onAnimatingChange?.(animating);
    };

    const run = (action: string, task: () => Promise<void>): void => {
        pendingAnimations++;
        notifyAnimating();
        const finish = (): void => {
            pendingAnimations--;
            notifyAnimating();
        };
        try
        {
            void task().catch((error) => warn(action, error)).finally(finish);
        }
        catch (error)
        {
            warn(action, error);
            finish();
        }
    };

    const ready = (): void => {
        if (disposed || resultReady)
            return;
        resultReady = true;
        onResultReady();
    };

    const setHealth = (input: SceneInput): void => {
        const match = input.match;
        const health = input.matchEnded || match === null || match.startingHp <= 0
            ? 1
            : Math.min(1, (match.hp[input.localPlayerId] ?? match.startingHp) / match.startingHp);
        if (health === healthSeen)
            return;
        healthSeen = health;
        scene.setHealth(health);
    };

    const setDeadline = (deadline: number | null): void => {
        if (deadline === deadlineSeen)
            return;
        deadlineSeen = deadline;
        if (urgencyTimer !== null)
        {
            clearInterval(urgencyTimer);
            urgencyTimer = null;
        }
        const updateUrgency = (): void => {
            scene.setUrgency(turnUrgency(deadlineSeen, performance.now()));
        };
        updateUrgency();
        if (deadline !== null)
            urgencyTimer = setInterval(updateUrgency, URGENCY_UPDATE_MS);
    };

    const applyRoundEnd = (winner: Side, matchOver: boolean): void => {
        if (!matchOver)
        {
            run("roundEnd", () => scene.roundEnd(winner, false));
            return;
        }
        const token = resultToken;
        finalCardPending = true;
        void (async () => {
            try
            {
                await scene.roundEnd(winner, true);
                if (disposed || token !== resultToken)
                    return;
                finalCardPending = false;
                ready();
            }
            catch (error)
            {
                if (disposed || token !== resultToken)
                    return;
                finalCardPending = false;
                warn("roundEnd", error);
                ready();
            }
        })();
    };

    const processBatches = (input: SceneInput): boolean => {
        let hasTurnStart = false;
        while (processed < input.updateLog.length)
        {
            const batch = input.updateLog[processed++];
            if (batch.matchId !== input.matchId)
                continue;
            const updates = batch.updates;
            for (let i = 0; i < updates.length; i++)
            {
                const update = updates[i];
                switch (update.type)
                {
                    case "loadout_announcement":
                        run("showLoadout", () => scene.showLoadout(update.shellCounts));
                        break;
                    case "turn_start":
                        hasTurnStart = true;
                        run("passGun", () => scene.passGun(sideOf(update.playerId, input.localPlayerId)));
                        break;
                    case "shot_outcome":
                        run("shot", () => scene.shot(
                            sideOf(update.shooterId, input.localPlayerId),
                            sideOf(update.targetId, input.localPlayerId),
                            update.shell,
                        ));
                        break;
                    case "round_end":
                        applyRoundEnd(
                            sideOf(update.winnerId, input.localPlayerId),
                            updates.slice(i + 1).some((later) => later.type === "match_end"),
                        );
                        break;
                }
            }
        }
        return hasTurnStart;
    };

    const syncScene = (input: SceneInput): void => {
        if (!input.matchEnded && input.match !== null)
        {
            scene.sync({
                holder: sideOf(input.match.turnId, input.localPlayerId),
                opponentAway: input.opponentAway,
            });
        }
    };

    const startSession = (input: SceneInput, resyncFirst: boolean): void => {
        resultToken++;
        resultReady = false;
        finalCardPending = false;
        processed = 0;
        started = true;
        currentMatchId = input.matchId;
        syncRevisionSeen = input.syncRevision;
        lastAway = input.opponentAway;
        lastName = input.opponentName;
        scene.setOpponentName(input.opponentName);
        setHealth(input);
        setDeadline(input.turnEndsAt);

        if (input.matchEnded)
        {
            ready();
            return;
        }
        const match = input.match;
        if (match === null)
            return;

        if (resyncFirst)
            syncScene(input);
        run("intro", () => scene.intro());
        scene.setOpponentAway(input.opponentAway);
        // Skip history already represented by the snapshot.
        const hasHistoryAction = input.updateLog.some((batch) =>
            batch.matchId === input.matchId && batch.updates.some((update) =>
                update.type === "shot_outcome" || update.type === "round_end" || update.type === "match_end"));
        if (hasHistoryAction)
            processed = input.updateLog.length;
        const hasTurnStart = processBatches(input);
        if (!hasTurnStart)
            run("passGun", () => scene.passGun(sideOf(match.turnId, input.localPlayerId)));
    };

    const update = (input: SceneInput): void => {
        if (disposed)
            return;

        if (!started)
        {
            if (input.matchEnded || (input.matchId !== null && input.match !== null))
                startSession(input, false);
            return;
        }

        if (input.matchId !== null && input.matchId !== currentMatchId)
        {
            startSession(input, true);
            return;
        }

        if (input.syncRevision !== syncRevisionSeen)
        {
            syncRevisionSeen = input.syncRevision;
            resultToken++;
            finalCardPending = false;
            processed = 0;
            syncScene(input);
            lastAway = input.opponentAway;
        }

        if (input.opponentAway !== lastAway)
        {
            lastAway = input.opponentAway;
            scene.setOpponentAway(input.opponentAway);
        }

        if (input.opponentName !== lastName)
        {
            lastName = input.opponentName;
            scene.setOpponentName(input.opponentName);
        }

        setHealth(input);
        setDeadline(input.turnEndsAt);

        if (input.matchId !== null)
            processBatches(input);

        if (input.matchEnded && !finalCardPending)
            ready();
    };

    return {
        update,
        dispose(): void {
            disposed = true;
            resultToken++;
            finalCardPending = false;
            if (urgencyTimer !== null)
                clearInterval(urgencyTimer);
        },
    };
}
