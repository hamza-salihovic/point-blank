import {
	achievementSchema,
	type Achievement,
	type UserExtendedStats,
} from "@pointblank/shared";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Alert } from "../components/ui/Alert";
import { PageHeader } from "../components/ui/PageHeader";
import { fetchStats } from "../hooks/profile";
import { usePageTitle } from "../hooks/usePageTitle";

// Fixed order for category sections and their display names
const statInfo = [
	{ stat: "playtime", label: "Playtime" },
	{ stat: "gamesWon", label: "Wins" },
	{ stat: "gamesLost", label: "Losses" },
	{ stat: "shotsFired", label: "Shots fired" },
	{ stat: "gamesPlayed", label: "Games played" },
];

const labelOf = (stat: string): string => statInfo.find((entry) => entry.stat === stat)?.label ?? stat;

const statRank = (stat: string): number => {
	const index = statInfo.findIndex((entry) => entry.stat === stat);
	return index === -1 ? statInfo.length : index;
};

// Compact amounts for bars and thresholds; playtime keeps seconds so targets stay exact
function formatValue(stat: string, value: number): string
{
	if (stat !== "playtime")
		return String(value);
	const hours = Math.floor(value / 3600);
	const minutes = Math.floor((value % 3600) / 60);
	const seconds = Math.floor(value % 60);
	const parts: string[] = [];
	if (hours > 0)
		parts.push(`${hours}h`);
	if (minutes > 0)
		parts.push(`${minutes}m`);
	if (seconds > 0 || parts.length === 0)
		parts.push(`${seconds}s`);
	return parts.join(" ");
}

// Unlock happens strictly past the threshold, so the goal is the first passing value
const targetOf = ({ value, operation }: Achievement["requirement"]): number =>
	operation === "greater" ? value + 1 : value;

function requirementText(requirement: Achievement["requirement"]): string
{
	const { stat, value, operation } = requirement;
	if (operation === "greater")
		return `${labelOf(stat)}: at least ${formatValue(stat, targetOf(requirement))}`;
	return `${labelOf(stat)}: ${operation === "smaller" ? "less than" : "exactly"} ${formatValue(stat, value)}`;
}

function statValue(stats: UserExtendedStats | null, stat: string): number | null
{
	if (stats === null)
		return null;
	const value = Number(stats[stat as keyof UserExtendedStats]);
	return Number.isFinite(value) ? value : null;
}

// Teapot names are the only marker the API gives for this collection
const isTeapot = (achievement: Achievement): boolean => /teapot/i.test(achievement.name);

// Groups stay in a fixed order; tiers inside each group go from easiest to hardest
function groupByStat(achievements: Achievement[]): { stat: string; items: Achievement[] }[]
{
	const groups = new Map<string, Achievement[]>();
	for (const achievement of achievements)
	{
		const { stat } = achievement.requirement;
		groups.set(stat, [...(groups.get(stat) ?? []), achievement]);
	}
	return [...groups.keys()]
		.sort((a, b) => statRank(a) - statRank(b))
		.map((stat) => ({
			stat,
			items: [...groups.get(stat)!].sort((a, b) => a.requirement.value - b.requirement.value),
		}));
}

function Progress({ value, label, barClass = "bg-ok" }: { value: number; label: string; barClass?: string })
{
	const percent = Math.max(0, Math.min(100, Math.round(value)));
	return (
		<div
			role="progressbar"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={percent}
			className="h-1.5 overflow-hidden rounded-full bg-hp-track"
		>
			<div className={`h-full rounded-full ${barClass}`} style={{ width: `${percent}%` }} />
		</div>
	);
}

function TierRow({ achievement, tier }: { achievement: Achievement; tier: number })
{
	const { name, unlocked, requirement } = achievement;
	return (
		<li className={`flex gap-3 rounded-control border px-3 py-2 ${unlocked ? "border-ok/60 bg-surface-2" : "border-line"}`}>
			<span
				className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums ${
					unlocked ? "border-ok text-ok" : "border-line text-faint"
				}`}
			>
				{tier}
			</span>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					<p className={`text-sm font-medium ${unlocked ? "text-ink" : "text-muted"}`}>{name}</p>
					<span className={`text-xs font-medium ${unlocked ? "text-ok" : "text-faint"}`}>
						{unlocked ? "Unlocked" : "Locked"}
					</span>
				</div>
				<p className="mt-0.5 text-xs text-faint">{requirementText(requirement)}</p>
			</div>
		</li>
	);
}

function StatGroup({ stat, items, stats }: { stat: string; items: Achievement[]; stats: UserExtendedStats | null })
{
	const unlocked = items.filter((a) => a.unlocked).length;
	const next = items.find((a) => !a.unlocked);
	const current = statValue(stats, stat);
	const target = next?.requirement.operation === "greater" ? targetOf(next.requirement) : null;
	// A locked next tier cannot be a full bar
	const percent = current !== null && target !== null
		? Math.min(99, (current / Math.max(target, 1)) * 100)
		: null;
	const summary = current !== null && target !== null
		? `${formatValue(stat, current)} / ${formatValue(stat, target)}`
		: next === undefined ? "All tiers unlocked" : `${unlocked} of ${items.length} unlocked`;

	return (
		<section aria-label={labelOf(stat)} className="min-w-0 flex-1 basis-80 rounded-card border border-line bg-surface p-5">
			<header className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="text-base font-medium text-ink">{labelOf(stat)}</h2>
				<p className="text-xs tabular-nums text-faint">{summary}</p>
			</header>
			{percent !== null && (
				<div className="mt-3">
					<Progress value={percent} label={`${labelOf(stat)} progress`} />
				</div>
			)}
			<ol className="mt-4 space-y-2">
				{items.map((achievement, index) => (
					<TierRow key={achievement.name} achievement={achievement} tier={index + 1} />
				))}
			</ol>
		</section>
	);
}

function TeapotCollection({ items }: { items: Achievement[] })
{
	const collected = items.filter((a) => a.unlocked).length;
	return (
		<section aria-label="Teapot collection" className="rounded-card border border-brass/40 bg-surface p-5">
			<header className="flex flex-wrap items-baseline justify-between gap-2">
				<h2 className="text-base font-medium text-ink">Teapot collection</h2>
				<p className="text-xs tabular-nums text-faint">{collected} of {items.length} collected</p>
			</header>
			<div className="mt-3">
				<Progress
					value={(collected / items.length) * 100}
					label="Teapot collection progress"
					barClass="bg-brass"
				/>
			</div>
			<ul className="mt-4 flex flex-wrap gap-2">
				{items.map(({ name, unlocked, requirement }) => (
					<li
						key={name}
						className={`min-w-0 flex-1 basis-52 rounded-control border px-3 py-2 ${
							unlocked ? "border-brass/60 bg-surface-2" : "border-dashed border-line"
						}`}
					>
						<div className="flex flex-wrap items-baseline justify-between gap-2">
							<p className={`text-sm font-medium ${unlocked ? "text-ink" : "text-muted"}`}>{name}</p>
							<span className={`text-xs font-medium ${unlocked ? "text-brass" : "text-faint"}`}>
								{unlocked ? "Collected" : "Missing"}
							</span>
						</div>
						<p className="mt-0.5 text-xs text-faint">{requirementText(requirement)}</p>
					</li>
				))}
			</ul>
		</section>
	);
}

async function loadAchievements(id: string): Promise<Achievement[]>
{
	const response = await fetch(`/api/users/${encodeURIComponent(id)}/achievements`, { credentials: "include" });
	if (!response.ok)
		throw new Error(`Could not load the achievements (${response.status})`);
	const parsed = achievementSchema.array().safeParse(await response.json());
	if (!parsed.success)
		throw new Error("The server sent achievements this page can't read");
	return parsed.data;
}

export function Achievements()
{
	usePageTitle("Achievements");
	const { user } = useAuth();
	const userId = user?.id ?? null;
	const [loaded, setLoaded] = useState<
		{ userId: string; achievements: Achievement[]; stats: UserExtendedStats | null } | null
	>(null);
	const [failure, setFailure] = useState<{ userId: string; message: string } | null>(null);

	useEffect(() =>
	{
		if (userId === null)
			return;
		let active = true;
		loadAchievements(userId).then(
			(achievements) =>
			{
				if (!active)
					return;
				setFailure(null);
				setLoaded({ userId, achievements, stats: null });
				// Progress bars are a bonus; a stats failure or slow response never hides the list
				fetchStats(userId).then(
					(stats) =>
					{
						if (active)
							setLoaded({ userId, achievements, stats });
					},
					() => {},
				);
			},
			(e: unknown) =>
			{
				if (active)
					setFailure({
						userId,
						message: e instanceof Error ? e.message : "Could not load the achievements",
					});
			},
		);
		return () =>
		{
			active = false;
		};
	}, [userId]);

	// State from another account never leaks into this one
	const data = loaded?.userId === userId ? loaded : null;
	const error = failure?.userId === userId ? failure.message : null;

	const all = data?.achievements ?? [];
	const unlockedCount = all.filter((a) => a.unlocked).length;
	const percent = all.length === 0 ? 0 : (unlockedCount / all.length) * 100;
	const teapots = all
		.filter(isTeapot)
		.sort((a, b) => statRank(a.requirement.stat) - statRank(b.requirement.stat));
	const groups = groupByStat(all.filter((a) => !isTeapot(a)));

	return (
		<div className="h-full overflow-y-auto px-5 py-12">
			<div className="mx-auto w-full max-w-7xl space-y-6">
				<PageHeader
					title="Achievements"
					description={data === null
						? "Your progress in Point Blank."
						: `${unlockedCount} of ${data.achievements.length} unlocked.`}
				/>
				{data !== null && <Progress value={percent} label="Overall achievement progress" />}
				{error !== null && <Alert variant="error">{error}</Alert>}
				{error === null && data === null && <p className="text-sm text-muted">Loading achievements…</p>}
				{teapots.length > 0 && <TeapotCollection items={teapots} />}
				{groups.length > 0 && (
					<div className="flex flex-wrap items-start gap-4">
						{groups.map(({ stat, items }) => (
							<StatGroup key={stat} stat={stat} items={items} stats={data?.stats ?? null} />
						))}
					</div>
				)}
			</div>
		</div>
	);
}
