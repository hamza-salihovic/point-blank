import { useEffect, useState } from "react";
import type {
    PlayerId,
    RunningMatchSnapshot,
    ShotOutcome,
    ShotTarget,
} from "@pointblank/shared";
import { Button } from "./ui/Button";
import goodbyeUrl from "../assets/audio/goodbye.mp3?url";

const URGENT_TURN_MS = 10_000;

type GameHudProps =
{
    // Client-maintained view of the running match. During normal play (#43), the server
    // does NOT send `game:snapshot`: the client builds and updates this view locally from
    // `game:updates`, and only replaces it from `game:snapshot` on reconnect/stand-in takeover.
    state: RunningMatchSnapshot;
    lastShot?: ShotOutcome | null;
    roundWinnerId?: PlayerId | null;
    playerId: string;
    usernames: Record<string, string>;
    shoot : (target: ShotTarget) => void;
    onForfeit: () => void;
    error?: string;
    pending?: boolean;
    turnEndsAt?: number | null;
    clockPaused?: boolean;
    timedOut?: boolean;
    showShellCounts?: boolean;
};

function TurnClock({ endsAt, paused }: { endsAt: number | null; paused: boolean })
{
    const [now, setNow] = useState(() => performance.now());

    useEffect(() =>
    {
        if (paused || endsAt === null)
            return;
        const timer = setInterval(() => setNow(performance.now()), 250);
        return () => clearInterval(timer);
    }, [endsAt, paused]);

    const remaining = endsAt === null ? 0 : Math.max(0, endsAt - now);
    const urgent = !paused && remaining <= URGENT_TURN_MS;
    return (
        <p
            role="timer"
            className={`font-mono text-xs tabular-nums ${urgent ? "text-live-soft motion-safe:animate-pulse" : paused ? "text-faint" : "text-muted"}`}
        >
            {paused ? "Turn timer paused" : `Turn timer ${Math.ceil(remaining / 1000)}s`}
        </p>
    );
}

function HpBar({ current, max }: { current: number; max: number })
{
    if (max < 1)
        return <span className="block text-xs text-faint">—</span>;
    return (
        <div className="flex gap-1" role="img" aria-label={`${current} of ${max} HP`}>
            {Array.from({ length: max }, (_, index) => (
                <span
                    key={index}
                    className={`h-1.5 w-5 rounded-sm ${index < current ? "bg-live" : "bg-hp-track"}`}
                />
            ))}
        </div>
    );
}

export function GameHud({ state, lastShot, roundWinnerId, playerId, usernames, shoot, onForfeit, error, pending, turnEndsAt = null, clockPaused = false, timedOut = false, showShellCounts = false }: GameHudProps)
{
    const   [firstId, secondId] = state.players;
    if (playerId !== firstId && playerId !== secondId)
        return (<p className="p-6 text-center text-sm text-muted">Waiting for players…</p>);
    const   enemyId = playerId === firstId ? secondId : firstId;
    const   playerHp = state.hp[playerId] ?? 0;
    const   enemyHp = state.hp[enemyId] ?? 0;
    const   playerWins = state.roundWins[playerId] ?? 0;
    const   enemyWins = state.roundWins[enemyId] ?? 0;
    const   playerName = usernames[playerId] ?? "You";
    const   enemyName =  usernames[enemyId] ?? "Your opponent";
    const   whosTurn = state.turnId === playerId;
    const   enemyTurn = state.turnId === enemyId;
    const   roundOver = roundWinnerId != null;
    const   totalShells = state.shellCounts.live + state.shellCounts.blank;
    let   lastActionText = "";
    if (lastShot)
    {
        const   shooter = usernames[lastShot.shooterId] ?? (lastShot.shooterId === enemyId ? "Your opponent" : "You");
        const   targetName = lastShot.targetId === enemyId ? (usernames[enemyId] ?? (shooter === "Your opponent" ? "themself" : "your opponent")) : (usernames[playerId] ?? (shooter === "You" ? "yourself" : "you"));
        lastActionText = `${shooter} took a shot at ${targetName} with a ${lastShot.shell} shell`;
    }
    let roundEnd = "";
    if (roundWinnerId)
    {
        const winnerName = roundWinnerId === playerId ? playerName : enemyName;
        if (winnerName === "You")
            roundEnd = `You have won Round ${state.round - 1}`;
        else
            roundEnd = `${winnerName} has won Round ${state.round - 1}`;
    }
    return (
        <div className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-6 p-4 sm:p-6">
            <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
                <p className="text-sm text-muted">Round {state.round} · best of {state.maxRounds}</p>
                <p className="font-mono text-sm text-ink">{playerWins} – {enemyWins}</p>
            </div>

            <section>
                <div className="flex items-start justify-between gap-4">
                    <p className={`min-w-0 truncate text-base font-semibold ${enemyTurn ? "text-ink" : "text-muted"}`}>
                        {enemyName}
                    </p>
                    <div className="shrink-0 text-right">
                        <p className="text-xs text-muted">HP {enemyHp}/{state.startingHp}</p>
                        <div className="mt-1.5 flex justify-end">
                            <HpBar current={enemyHp} max={state.startingHp} />
                        </div>
                    </div>
                </div>
            </section>

            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
                <p aria-live="polite" className={`text-sm ${whosTurn ? "text-ink" : "text-muted"}`}>
                    {whosTurn ? "Your turn" : `${enemyName}'s turn`}
                </p>
                {(turnEndsAt !== null || clockPaused) && (
                    <TurnClock key={`${turnEndsAt ?? "paused"}-${clockPaused}`} endsAt={turnEndsAt} paused={clockPaused} />
                )}
                {showShellCounts && (
                    <p className="text-xs text-muted">
                        Live {state.shellCounts.live} · Blank {state.shellCounts.blank}
                    </p>
                )}
                {lastShot && (
                    <p key={`${state.round}-${totalShells}`} className="max-w-sm text-sm text-muted motion-safe:animate-last-action">
                        {lastActionText}
                    </p>
                )}
                {lastShot && timedOut && (
                    <p className="text-xs text-warn">Time ran out — auto shot</p>
                )}
                {roundOver && (
                    <p key={state.round} className="text-sm font-semibold text-ink motion-safe:animate-round-win motion-reduce:animate-round-win-reduced">
                        {roundEnd}
                    </p>
                )}
                {error && (
                    <p role="alert" className="text-sm text-live-soft">{error}</p>
                )}
            </div>

            <section className="border-t border-line pt-4">
                <div className="flex items-start justify-between gap-4">
                    <p className="min-w-0 truncate text-base font-semibold">{playerName}</p>
                    <div className="shrink-0 text-right">
                        <p className="text-xs text-muted">HP {playerHp}/{state.startingHp}</p>
                        <div className="mt-1.5 flex justify-end">
                            <HpBar current={playerHp} max={state.startingHp} />
                        </div>
                    </div>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    <Button
                        variant="secondary"
                        className="pointer-events-auto"
                        disabled={!whosTurn || pending}
                        onClick={() => shoot("self")}
                    >
                        Shoot yourself
                    </Button>
                    <Button
                        variant="primary"
                        className="pointer-events-auto"
                        disabled={!whosTurn || pending}
                        onClick={() => shoot("opponent")}
                    >
                        Shoot {enemyName}
                    </Button>
                </div>
                <div className="mt-2 flex justify-end">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="pointer-events-auto"
                        onClick={() => {
                            if (!window.confirm("Are you sure you want to forfeit the match?"))
                                return;
							const audio = new Audio(goodbyeUrl);
							audio.volume = 1;
							audio.play().catch(()=>{}); 
                            onForfeit();
                        }}
                    >
                        Forfeit match
                    </Button>
                </div>
            </section>
        </div>
    );
}
