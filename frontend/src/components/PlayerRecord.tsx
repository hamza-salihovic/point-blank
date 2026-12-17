import type { MatchEntry, UserExtendedStats } from "@pointblank/shared";
import { useEffect, useState } from "react";
import { useUsernames } from "../game/useUsernames";
import { fetchMatches, fetchStats } from "../hooks/profile";
import { Alert } from "./ui/Alert";
import { EmptyState } from "./ui/EmptyState";

type Loaded<T> =
	| { kind: "loading" }
	| { kind: "error" }
	| { kind: "loaded"; data: T };

// `load` has to be a stable function, or every render would fetch again
function useLoaded<T>(load: (userId: string) => Promise<T>, userId: string): Loaded<T>
{
	const [state, setState] = useState<Loaded<T>>({ kind: "loading" });

	useEffect(() =>
	{
		let active = true;
		load(userId)
			.then((data) =>
			{
				if (active)
					setState({ kind: "loaded", data });
			})
			.catch(() =>
			{
				if (active)
					setState({ kind: "error" });
			});
		return () =>
		{
			active = false;
		};
	}, [load, userId]);

	return state;
}

// Bot matches count too, like in the match list below the numbers
function statRows(stats: UserExtendedStats | null): [string, string][]
{
	if (stats === null)
		return [["Wins", "—"], ["Losses", "—"], ["Win rate", "—"]];
	const { gamesWon, gamesLost, gamesPlayed } = stats;
	return [
		["Wins", String(gamesWon)],
		["Losses", String(gamesLost)],
		["Win rate", gamesPlayed === 0 ? "—" : `${Math.round((gamesWon / gamesPlayed) * 100)}%`],
	];
}

export function PlayerStats({ userId }: { userId: string })
{
	const stats = useLoaded(fetchStats, userId);

	return (
		<div className="mt-8">
			{stats.kind === "error" && (
				<div className="mb-4">
					<Alert variant="error">Could not load the stats.</Alert>
				</div>
			)}
			<dl className="grid grid-cols-3 gap-4 border-y border-line py-4">
				{statRows(stats.kind === "loaded" ? stats.data : null).map(([term, value]) => (
					<div key={term}>
						<dt className="text-xs text-faint">{term}</dt>
						<dd className="mt-1 text-lg tabular-nums text-ink">{value}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}

function outcomeOf(match: MatchEntry, userId: string): { label: string; className: string }
{
	if (match.status === "ABORTED")
		return { label: "ABORTED", className: "text-warn" };
	if (match.status !== "FINISHED")
		return { label: "IN PROGRESS", className: "text-warn" };
	// A finished match always has a winner. No winnerId means a bot or a since deleted user won
	return match.winnerId === userId
		? { label: "WIN", className: "text-ok" }
		: { label: "LOSS", className: "text-live" };
}

const opponentOf = (match: MatchEntry, userId: string): string | null =>
	match.player1Id === userId ? match.player2Id : match.player1Id;

function MatchList({ matches, userId }: { matches: MatchEntry[]; userId: string })
{
	const opponentIds = matches.map((match) => opponentOf(match, userId)).filter((id) => id !== null);
	const usernames = useUsernames([...new Set(opponentIds)]);

	function opponentName(match: MatchEntry): string
	{
		if (match.isBotMatch)
			return "CPU";
		const id = opponentOf(match, userId);
		return id === null ? "Deleted user" : usernames[id] ?? "Unknown";
	}

	return (
		<ul className="max-h-96 divide-y divide-line overflow-y-auto border-y border-line">
			{matches.map((match) =>
			{
				const outcome = outcomeOf(match, userId);
				return (
					<li key={match.id}>
						<details>
							<summary className="cursor-pointer py-3 text-sm text-ink">
								Match <span className="font-mono">{match.id.slice(0, 8)}…</span> played at{" "}
								<time dateTime={match.startedAt}>{new Date(match.startedAt).toLocaleString()}</time>{" "}
								<span className={`font-medium ${outcome.className}`}>{outcome.label}</span>
							</summary>
							<dl className="grid gap-x-6 gap-y-1 pb-3 text-xs sm:grid-cols-2">
								<div className="flex gap-2">
									<dt className="text-faint">Match ID</dt>
									<dd className="min-w-0 break-all font-mono text-muted">{match.id}</dd>
								</div>
								<div className="flex gap-2">
									<dt className="text-faint">Other player</dt>
									<dd className="text-muted">{opponentName(match)}</dd>
								</div>
								<div className="flex gap-2">
									<dt className="text-faint">Bot match</dt>
									<dd className="text-muted">{match.isBotMatch ? "Yes" : "No"}</dd>
								</div>
							</dl>
						</details>
					</li>
				);
			})}
		</ul>
	);
}

export function MatchHistory({ userId }: { userId: string })
{
	const matches = useLoaded(fetchMatches, userId);

	return (
		<section className="mt-8">
			<div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="text-sm font-medium text-ink">Recent matches</h2>
				<p className="text-xs text-faint">Last games and how they ended</p>
			</div>
			{matches.kind === "loading" && <p className="text-sm text-muted">Loading matches…</p>}
			{matches.kind === "error" && <Alert variant="error">Could not load the matches.</Alert>}
			{matches.kind === "loaded" && (matches.data.length === 0
				? <EmptyState title="No matches yet" />
				: <MatchList matches={matches.data} userId={userId} />)}
		</section>
	);
}
