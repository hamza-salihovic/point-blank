import type { LeaderboardEntry } from "@pointblank/shared";
import { Link } from "react-router-dom";

const cell = "px-3 py-2";
// Numbers in one column line up when every digit has the same width
const numberCell = `${cell} text-right font-mono tabular-nums`;

type LeaderboardTableProps =
{
    entries: LeaderboardEntry[];
    // The logged-in user's row is highlighted when they're in the list
    myId: string | null;
};

export function LeaderboardTable({ entries, myId }: LeaderboardTableProps)
{
    return (
        <table className="w-full text-sm">
            <caption className="sr-only">Top players by wins, ties go to fewer losses</caption>
            <thead className="border-b border-line text-muted">
                <tr>
                    <th scope="col" className={`${cell} text-left font-normal`}>Rank</th>
                    <th scope="col" className={`${cell} text-left font-normal`}>Player</th>
                    <th scope="col" className={`${cell} text-right font-normal`}>Wins</th>
                    <th scope="col" className={`${cell} text-right font-normal`}>Losses</th>
                </tr>
            </thead>
            <tbody>
                {entries.map((entry) =>
                {
                    const mine = entry.user.id === myId;
                    return (
                        <tr key={entry.user.id} className={`border-b border-line last:border-b-0 ${mine ? "bg-surface-2 font-bold" : ""}`}>
                            <td className={`${cell} font-mono tabular-nums`}>{entry.rank}</td>
                            <td className={`${cell} break-words`}>
                                <Link to={`/profile/${entry.user.id}`} className="hover:underline">{entry.user.username}</Link>
                                {/* Not by colour alone: the highlight also says it in words */}
                                {mine && <span className="text-muted"> (you)</span>}
                            </td>
                            <td className={numberCell}>{entry.gamesWon}</td>
                            <td className={numberCell}>{entry.gamesLost}</td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}
