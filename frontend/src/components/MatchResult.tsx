import type { GameMatchEndedPayload } from "@pointblank/shared";

type MatchResultProps =
{
    result: GameMatchEndedPayload;
    playerId: string;
    usernames: Record<string, string>;
    backToLobby: () => void;
}


export function MatchResult ({result, playerId, usernames, backToLobby} : MatchResultProps)
{
    const hasWon = result.winnerUserId === playerId;
    const winnerName = usernames[result.winnerUserId] ?? (hasWon ? "You" : "Your opponent");
    let     resultText = "";
    let     endText = "";
    if (result.reason === "forfeit")
        endText = winnerName === "You" ? "You have won the game by forfeit!" : `${winnerName} has won the game by forfeit!`;
    else
        endText = winnerName === "You" ? "You have won the game!" : `${winnerName} has won the game!`;
    if (hasWon)
        resultText = "VICTORY";
    else
        resultText = "DEFEAT";
    return (
        <div className={`flex min-h-dvh flex-col items-center justify-between gap-6 p-4 text-center ${hasWon ? "bg-green-900 motion-safe:animate-victory" : "bg-red-900 motion-safe:animate-defeat"}`}>
                <p className="text-4xl sm:text-6xl font-black font-mono tracking-widest mt-8 sm:mt-60 text-shadow-lg text-shadow-black/70">
                    {resultText}
                </p>
                <p>{endText}</p>
                <button className="w-48 rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40" 
                    onClick={backToLobby}>Lobby
                </button>
                <p className="text-xs opacity-50">
                    Match ID: {result.matchId}
                </p>
        </div>
    );
}
