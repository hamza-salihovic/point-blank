import type {
    PlayerId,
    RunningMatchSnapshot,
    ShotOutcome,
    ShotTarget,
} from "@pointblank/shared";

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
    error?: string;
    pending?: boolean;
};

export function GameHud({ state, lastShot, roundWinnerId, playerId, usernames, shoot, error, pending }: GameHudProps)
{
    const   [firstId, secondId] = state.players;
    if (playerId !== firstId && playerId !== secondId)
        return (<p>Waiting for players...</p>);
    const   enemyId = playerId === firstId ? secondId : firstId;
    const   playerHp = state.hp[playerId] ?? 0;
    const   enemyHp = state.hp[enemyId] ?? 0;
    const   playerLostHp = Math.max(0, state.startingHp - playerHp);
    const   enemyLostHp = Math.max(0, state.startingHp - enemyHp);
    const   playerWins = state.roundWins[playerId] ?? 0;
    const   enemyWins = state.roundWins[enemyId] ?? 0;
    const   playerName = usernames[playerId] ?? "You";
    const   enemyName =  usernames[enemyId] ?? "Your opponent";
    const   whosTurn = state.turnId === playerId;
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
        <div className="flex min-h-full flex-col justify-between p-4">
            <section className="flex flex-col items-center gap-2">
                <p>Round: {state.round} Score: {playerWins} - {enemyWins} best of {state.maxRounds}</p>
                <p>{enemyName}: <span className="text-red-500">{"♥".repeat(enemyHp)}</span><span className="text-zinc-600">{"♡".repeat(enemyLostHp)}</span></p>
                {error && <p>{error}</p>}
            </section>
            <section className="flex flex-col items-center gap-8 text-center">
                <p>{whosTurn ? "YOUR TURN" : `${enemyName}'s TURN`}</p>
                <p>Shells: {totalShells} Blank: {state.shellCounts.blank} Live: {state.shellCounts.live}</p>
                {lastShot && <p key={`${state.round}-${totalShells}`} className="motion-safe:animate-last-action">{lastActionText}</p>}
                {roundOver && <p key={state.round} className="motion-safe:animate-round-win motion-reduce:animate-round-win-reduced">{roundEnd}</p>}
            </section>
            <div aria-hidden="true"> {/*This lifts the second section up by half*/}
            </div>
            <section className="flex flex-col items-center gap-2">
                <p>{playerName}: <span className="text-red-500">{"♥".repeat(playerHp)}</span><span className="text-zinc-600">{"♡".repeat(playerLostHp)}</span></p>
                <section className="flex flex-col items-center sm:flex-row sm:justify-center gap-4">
                    <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40"
                    disabled={!whosTurn || pending}
                    onClick={() => shoot("self")}>Shoot yourself!
                    </button>
                    <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40"
                    disabled={!whosTurn || pending}
                    onClick={() => shoot("opponent")}>Shoot {usernames[enemyId] ?? "your opponent"}!</button>
                </section>
            </section>
        </div>
    );
}
