import type { MatchResult as MatchResultData } from "@pointblank/shared";
import { Button } from "./ui/Button";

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
        bgClass = "bg-overlay";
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

    let scoreLine: string | null = null;
    if (result.kind !== "terminated")
    {
        const opponentId = Object.keys(result.roundWins).find((id) => id !== playerId);
        const playerScore = result.roundWins[playerId] ?? 0;
        const opponentScore = opponentId === undefined ? 0 : result.roundWins[opponentId] ?? 0;
        scoreLine = `${playerScore} – ${opponentScore}`;
    }

    return (
        <div className={`flex min-h-full flex-col items-center justify-center gap-6 p-6 text-center ${bgClass}`}>
            <p className="text-xs text-white/60">
                {result.kind === "terminated" ? "Match ended" : "Match complete"}
            </p>
            <p className="text-3xl font-semibold text-white sm:text-4xl">
                {resultText}
            </p>
            <p className="max-w-sm text-sm text-white/75">{endText}</p>
            {scoreLine !== null && (
                <p className="font-mono text-base text-white/90">
                    {scoreLine}
                </p>
            )}

            <Button variant="contrast" onClick={backToLobby} className="min-w-44">
                Back to lobby
            </Button>

            <p className="font-mono text-xs text-white/40">
                Match ID {matchId}
            </p>
        </div>
    );
}
