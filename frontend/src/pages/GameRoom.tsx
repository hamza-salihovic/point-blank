import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import WebGL from "three/addons/capabilities/WebGL.js";
import { GameHud } from "../components/GameHud";
import { MatchResult } from "../components/MatchResult";
import fireBlankUrl from "../assets/audio/fireBlank.mp3?url";
import fireLiveUrl from "../assets/audio/fireLive.mp3?url";
import type { GameUpdateBatch } from "../game/GameState";
import type {
    MatchResult as MatchResultData,
    PlayerId,
    RunningMatchSnapshot,
    ShotOutcome,
    ShotTarget,
} from "@pointblank/shared";

const GameStage = lazy(() =>
    import("../components/GameStage").then((module) => ({ default: module.GameStage })),
);

type StageBoundaryProps = { fallback: ReactNode; children: ReactNode; onError: () => void };

class StageBoundary extends Component<StageBoundaryProps, { failed: boolean }>
{
    state = { failed: false };

    static getDerivedStateFromError(): { failed: boolean }
    {
        return { failed: true };
    }

    componentDidCatch(error: unknown): void
    {
        // eslint-disable-next-line no-console -- stage failures need a visible diagnostic
        console.warn("3D game stage failed", error);
        this.props.onError();
    }

    render(): ReactNode
    {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}

type GameRoomProps =
{
    matchId: string | null;
    // Client-maintained match view state (reduced from `game:updates` in #43; the server
    // only sends `game:snapshot` on reconnect or stand-in takeover, not on normal turns).
    state: RunningMatchSnapshot;
    lastShot?: ShotOutcome | null;
    roundWinnerId?: PlayerId | null;
    matchEnded: { matchId: string; result: MatchResultData } | null;
    playerId: string;
    usernames: Record<string, string>;
    error?: string;
    pending?: boolean;
    opponentAway: boolean;
    turnEndsAt: number | null;
    timedOut: boolean;
    clockPaused: boolean;
    updateLog: readonly GameUpdateBatch[];
    syncRevision: number;
    shoot: (target: ShotTarget) => void;
    onForfeit: () => void;
    backToLobby: () => void;
};

export function GameRoom({matchId, state, lastShot, roundWinnerId, matchEnded, playerId, usernames, error, pending, opponentAway, turnEndsAt, timedOut, clockPaused, updateLog, syncRevision, shoot, onForfeit, backToLobby} : GameRoomProps)
{
    const [webgl] = useState(() => WebGL.isWebGL2Available());
    const [sceneUnavailable, setSceneUnavailable] = useState(false);
    const [readyMatchId, setReadyMatchId] = useState<string | null>(null);
    const use2d = !webgl || sceneUnavailable;
    const soundSeen = useRef<ShotOutcome | null>(null);

    // In 3D the scene fires the sound with the muzzle flash; the 2D fallback has no scene to wait for.
    useEffect(() =>
    {
        if (lastShot == null || lastShot === soundSeen.current)
            return;
        soundSeen.current = lastShot;
        if (!use2d)
            return;
        const url = lastShot.shell === "live" ? fireLiveUrl : fireBlankUrl;
        const audio = new Audio(url);
        audio.volume = 0.1;
        void audio.play().catch(() => {});
    }, [use2d, lastShot]);

    useEffect(() =>
    {
        if (matchEnded === null || use2d || readyMatchId === matchEnded.matchId)
            return;
        // Allows for a queued loadout (~6.6 s) plus pass, shot, and end-card hold (~4 s).
        const timer = setTimeout(() => setReadyMatchId(matchEnded.matchId), 15000);
        return () => clearTimeout(timer);
    }, [matchEnded, use2d, readyMatchId]);

    if (matchEnded && (use2d || readyMatchId === matchEnded.matchId))
    {
        return (
        <MatchResult
                matchId={matchEnded.matchId}
                result={matchEnded.result}
                playerId={playerId}
                usernames={usernames}
                backToLobby={backToLobby}
              />);
    }
    const hud = (
    <GameHud
            state={state}
            lastShot={lastShot}
            roundWinnerId={roundWinnerId}
            playerId={playerId}
            usernames={usernames}
            shoot={shoot}
            onForfeit={onForfeit}
            error={error}
            pending={pending || matchEnded !== null}
            turnEndsAt={turnEndsAt}
            clockPaused={clockPaused}
            timedOut={timedOut}
            showShellCounts={use2d}
          />);
    if (use2d)
        return (hud);
    return (
    <StageBoundary fallback={hud} onError={() => setSceneUnavailable(true)}>
        <Suspense fallback={hud}>
            <GameStage
                    matchId={matchId}
                    state={state}
                    lastShot={lastShot}
                    roundWinnerId={roundWinnerId}
                    matchEnded={matchEnded !== null}
                    playerId={playerId}
                    usernames={usernames}
                    shoot={shoot}
                    onForfeit={onForfeit}
                    error={error}
                    pending={pending}
                    opponentAway={opponentAway}
                    turnEndsAt={turnEndsAt}
                    timedOut={timedOut}
                    clockPaused={clockPaused}
                    updateLog={updateLog}
                    syncRevision={syncRevision}
                    onResultReady={() => {
                        if (matchEnded !== null)
                            setReadyMatchId(matchEnded.matchId);
                    }}
                    onUnavailable={() => setSceneUnavailable(true)}
                  />
        </Suspense>
    </StageBoundary>);
}
