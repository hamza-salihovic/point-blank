import type { MatchResult as MatchResultData } from "@pointblank/shared";

type MatchResultProps =
{
    matchId: string;
    result: MatchResultData;
    playerId: string;
    usernames: Record<string, string>;
    backToLobby: () => void;
}


export function MatchResult ({matchId, result, playerId, usernames, backToLobby} : MatchResultProps)
{
    let     resultText: string;
    let     endText: string;
    let     bgClass = "bg-red-900 motion-safe:animate-defeat";
    if (result.kind === "terminated")
    {
        resultText = "TERMINATED";
        endText = "The match was terminated due to a server error.";
        bgClass = "bg-zinc-900";
    }
    else
    {
        const hasWon = result.winnerId === playerId;
        const winnerName = usernames[result.winnerId] ?? (hasWon ? "You" : "Your opponent");
        if (result.kind === "forfeit")
            endText = winnerName === "You" ? "You have won the game by forfeit!" : `${winnerName} has won the game by forfeit!`;
        else
            endText = winnerName === "You" ? "You have won the game!" : `${winnerName} has won the game!`;
        if (hasWon)
        {
            resultText = "VICTORY";
            bgClass = "bg-green-900 motion-safe:animate-victory";
        }
        else
            resultText = "DEFEAT";
    }
    return (
        <div className={`flex min-h-full flex-col items-center justify-between gap-6 p-4 text-center ${bgClass}`}>
                <p className="text-4xl sm:text-6xl font-black font-mono tracking-widest mt-8 sm:mt-60 text-shadow-lg text-shadow-black/70">
                    {resultText}
                </p>
                <p>{endText}</p>
                <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40" 
                    onClick={backToLobby}>Lobby
                </button>
                <p className="text-xs opacity-50">
                    Match ID: {matchId}
                </p>
        </div>
    );
}
