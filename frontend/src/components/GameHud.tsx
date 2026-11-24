import type { GameState, ShotTarget } from "@pointblank/shared";

type GameHudProps =
{
    state: GameState;
    playerId: string;
    usernames: Record<string, string>;
    shoot : (target: ShotTarget) => void;
    error?: string;
    pending?: boolean;
};

export function GameHud({ state, playerId, usernames, shoot, error, pending }: GameHudProps)
{
    const   [first, second] = state.players;
    if (playerId !== first.userId && playerId !== second.userId)
        return (<p>Waiting for players...</p>);
    const   player = playerId === first.userId ? first : second;
    const   enemy = playerId === first.userId ? second : first;
    const   playerName = usernames[player.userId] ?? "You";
    const   enemyName =  usernames[enemy.userId] ?? "Your opponent";
    const   whosTurn = state.currentTurnUserId === player.userId;
    const   roundOver = state.roundWinnerUserId !== null;
    let   lastActionText = "";
    if (state.lastAction)
    {
        const   other = state.lastAction.shooterUserId === enemy.userId ? player : enemy;
        const   target = state.lastAction.target === "self" ? state.lastAction.shooterUserId : other.userId;
        const   shooter = usernames[state.lastAction.shooterUserId] ?? (state.lastAction.shooterUserId === enemy.userId ? "Your opponent" : "You");
        const   targetName = target === enemy.userId ? (usernames[enemy.userId] ?? (shooter === "Your opponent" ? "themself" : "your opponent")) : (usernames[player.userId] ?? (shooter === "You" ? "yourself" : "you"));
        lastActionText = `${shooter} took a shot at ${targetName} with a ${state.lastAction.shell} shell`;
    }
    let roundEnd = "";
    if (state.roundWinnerUserId)
    {
        const winnerName = state.roundWinnerUserId === player.userId ? playerName : enemyName;
        if (winnerName === "You")
            roundEnd = `You have won Round ${state.round}`;
        else
            roundEnd = `${winnerName} has won Round ${state.round}`;
    }
    return (
        <div className="flex min-h-dvh flex-col justify-between p-4">
            <section className="flex flex-col items-center gap-2">
                <p>Round: {state.round} Score: {player.roundWins} - {enemy.roundWins} best of {state.roundsToWin * 2 - 1}</p>
                <p>{enemyName}: <span className="text-red-500">{"♥".repeat(enemy.hp)}</span></p>
                {error && <p>{error}</p>}
            </section>
            <section className="flex flex-col items-center gap-8 text-center">
                <p>{whosTurn ? "YOUR TURN" : `${enemyName}'s TURN`}</p>
                <p>Shells: {state.totalShells} Blank: {state.blankCount} Live: {state.liveCount}</p>
                {state.lastAction && <p key={`${state.round}-${state.totalShells}`} className="motion-safe:animate-last-action">{lastActionText}</p>}
                {roundOver && <p key={state.roundWinnerUserId} className="motion-safe:animate-round-win">{roundEnd}</p>}
            </section>
            <div aria-hidden="true"> {/*This lifts the second section up by half*/}
            </div>
            <section className="flex flex-col items-center gap-2">
                <p>{playerName}: <span className="text-red-500">{"♥".repeat(player.hp)}</span></p>
                <section className="flex flex-col items-center sm:flex-row sm:justify-center gap-4">
                    <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40"
                    disabled={!whosTurn || roundOver || pending} 
                    onClick={() => shoot("self")}>Shoot yourself!
                    </button>
                    <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40"
                    disabled={!whosTurn || roundOver || pending} 
                    onClick={() => shoot("opponent")}>Shoot {usernames[enemy.userId] ?? "your opponent"}!</button>
                </section>
            </section>
        </div>
    );
}