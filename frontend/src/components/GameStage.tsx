import { useLayoutEffect, useRef, useState } from "react";
import type {
    PlayerId,
    RunningMatchSnapshot,
    ShotOutcome,
    ShotTarget,
} from "@pointblank/shared";
import { createScene, type GameScene } from "../canvas/scene";
import type { GameUpdateBatch } from "../game/GameState";
import { createSceneController, type SceneController } from "../game/sceneController";
import { GameHud } from "./GameHud";
import fireBlankUrl from "../assets/audio/fireBlank.mp3?url";
import fireLiveUrl from "../assets/audio/fireLive.mp3?url";

// Slow mode: wait for the scene's animations to finish before shooting. False allows shooting immediately.
const WAIT_FOR_ANIMATIONS = true;

type GameStageProps =
{
    matchId: string | null;
    state: RunningMatchSnapshot;
    lastShot?: ShotOutcome | null;
    roundWinnerId?: PlayerId | null;
    matchEnded: boolean;
    playerId: string;
    usernames: Record<string, string>;
    shoot: (target: ShotTarget) => void;
    onForfeit: () => void;
    error?: string;
    pending?: boolean;
    opponentAway: boolean;
    turnEndsAt: number | null;
    timedOut: boolean;
    clockPaused: boolean;
    updateLog: readonly GameUpdateBatch[];
    syncRevision: number;
    onResultReady: () => void;
    onUnavailable: () => void;
};

export function GameStage({
    matchId,
    state,
    lastShot,
    roundWinnerId,
    matchEnded,
    playerId,
    usernames,
    shoot,
    onForfeit,
    error,
    pending,
    opponentAway,
    turnEndsAt,
    timedOut,
    clockPaused,
    updateLog,
    syncRevision,
    onResultReady,
    onUnavailable,
}: GameStageProps)
{
    const [firstId, secondId] = state.players;
    const opponentName = usernames[playerId === firstId ? secondId : firstId] ?? "Your opponent";
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const controllerRef = useRef<SceneController | null>(null);
    const fpsRef = useRef<HTMLSpanElement>(null);
    const [animating, setAnimating] = useState(false);
    const onResultReadyRef = useRef(onResultReady);
    const onUnavailableRef = useRef(onUnavailable);

    useLayoutEffect(() =>
    {
        onResultReadyRef.current = onResultReady;
        onUnavailableRef.current = onUnavailable;
    }, [onResultReady, onUnavailable]);

    useLayoutEffect(() =>
    {
        const canvas = canvasRef.current;
        if (canvas === null)
            return;
        let scene: GameScene;
        try
        {
            scene = createScene(canvas, {
                gui: false,
                onShotFired: (shell) => {
                    const url = shell === "live" ? fireLiveUrl : fireBlankUrl;
                    const audio = new Audio(url);
                    audio.volume = 0.1;
                    void audio.play().catch(() => {});
                },
                onFps: (value) => {
                    if (fpsRef.current !== null)
                        fpsRef.current.textContent = `fps: ${value}`;
                },
            });
        }
        catch (error)
        {
            // eslint-disable-next-line no-console -- scene initialization failures need a visible diagnostic
            console.warn("3D scene initialization failed", error);
            onUnavailableRef.current();
            return;
        }
        const onContextLost = (event: Event): void => {
            event.preventDefault();
            onUnavailableRef.current();
        };
        canvas.addEventListener("webglcontextlost", onContextLost);
        const controller = createSceneController({
            scene,
            onResultReady: () => onResultReadyRef.current(),
            onAnimatingChange: setAnimating,
        });
        controllerRef.current = controller;
        return () =>
        {
            canvas.removeEventListener("webglcontextlost", onContextLost);
            controller.dispose();
            scene.dispose();
            controllerRef.current = null;
        };
    }, []);

    useLayoutEffect(() =>
    {
        controllerRef.current?.update({
            matchId,
            match: state,
            matchEnded,
            updateLog,
            syncRevision,
            opponentAway,
            opponentName,
            turnEndsAt: clockPaused ? null : turnEndsAt,
            localPlayerId: playerId,
        });
    }, [matchId, state, matchEnded, updateLog, syncRevision, opponentAway, opponentName, turnEndsAt, clockPaused, playerId]);

    return (
        <div className="relative h-full min-h-0 overflow-hidden bg-surface">
            <canvas
                ref={canvasRef}
                aria-label="3D game scene"
                className="block h-full w-full cursor-grab [image-rendering:pixelated] active:cursor-grabbing"
            />
            {!matchEnded && (
                <>
                    <div className="pointer-events-none absolute inset-0 flex justify-center">
                        <div className="pointer-events-none h-full w-full max-w-xl select-none overflow-y-auto [&_p]:text-shadow-hud">
                            <GameHud
                                state={state}
                                lastShot={lastShot}
                                roundWinnerId={roundWinnerId}
                                playerId={playerId}
                                usernames={usernames}
                                shoot={shoot}
                                onForfeit={onForfeit}
                                error={error}
                                pending={pending || (WAIT_FOR_ANIMATIONS && animating)}
                                turnEndsAt={turnEndsAt}
                                clockPaused={clockPaused}
                                timedOut={timedOut}
                            />
                        </div>
                    </div>
                    <p className="pointer-events-none absolute bottom-3 left-3 hidden text-xs text-faint text-shadow-hud sm:block">
                        Drag to look around
                    </p>
                    <span ref={fpsRef} className="pointer-events-none absolute bottom-3 right-3 font-mono text-xs tabular-nums text-faint text-shadow-hud">
                        fps: --
                    </span>
                </>
            )}
        </div>
    );
}
