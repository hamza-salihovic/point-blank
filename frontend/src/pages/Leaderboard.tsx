import { LEADERBOARD_SIZE, type LeaderboardEntry } from "@pointblank/shared";
import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../auth/AuthContext";
import { LeaderboardTable } from "../components/LeaderboardTable";
import { Alert } from "../components/ui/Alert";
import { ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { EmptyState } from "../components/ui/EmptyState";
import { PageHeader } from "../components/ui/PageHeader";
import { Spinner } from "../components/ui/Spinner";
import { fetchLeaderboard } from "../hooks/fetchLeaderboard";
import { usePageTitle } from "../hooks/usePageTitle";

export function Leaderboard()
{
    usePageTitle("Leaderboard");
    const { user } = useAuth();
    // null until the first answer arrives
    const [entries, setEntries] = useState<LeaderboardEntry[] | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() =>
    {
        let cancelled = false;
        fetchLeaderboard()
            .then((list) =>
            {
                if (!cancelled)
                    setEntries(list);
            })
            .catch((e: unknown) =>
            {
                if (!cancelled)
                    setError(e instanceof Error ? e.message : "Could not load the leaderboard");
            });
        return () =>
        {
            cancelled = true;
        };
    }, []);

    let content: ReactNode;
    if (error !== null)
        content = <Alert variant="error">{error}</Alert>;
    else if (entries === null)
        content = <p className="flex items-center gap-2 text-sm text-muted"><Spinner label="" />Loading the leaderboard...</p>;
    else if (entries.length === 0)
        content = <EmptyState title="No ranked matches yet" description="Win a match against another player to get on the board." action={<ButtonLink to="/lobby">Go to the lobby</ButtonLink>} />;
    else
        content = (
            <Card padded={false} className="overflow-x-auto">
                <LeaderboardTable entries={entries} myId={user?.id ?? null} />
            </Card>
        );

    return (
        <main className="h-full overflow-y-auto px-5 py-12">
            <div className="mx-auto w-full max-w-2xl space-y-6">
                <PageHeader title="Leaderboard" description={`The top ${LEADERBOARD_SIZE} players by wins. Matches against the CPU don't count.`} />
                {content}
            </div>
        </main>
    );
}
