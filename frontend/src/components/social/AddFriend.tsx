import type { MinimalUser } from "@pointblank/shared";
import { useState, useRef, type SubmitEvent } from "react";
import { useAuth } from "../../auth/AuthContext";
import { searchUsers } from "../../hooks/friends";
import { Link } from "react-router-dom";

const smallButton = "rounded-control border border-line px-2 text-sm text-ink hover:bg-ink/5 disabled:opacity-40";

type AddFriendProps =
{
    busy: boolean;
    onAdd: (id: string) => void;
    onClose: () => void;
};

export function AddFriend({ busy, onAdd, onClose }: AddFriendProps)
{
    const { user } = useAuth();
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<MinimalUser[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    // Only the newest search may show its results: an older, slower response is dropped
    const latestSearch = useRef(0);

    async function search(e: SubmitEvent<HTMLFormElement>)
    {
        e.preventDefault();
        const text = query.trim();
        if (text === "")
            return;
        setError(null);
        const searchId = ++latestSearch.current;
        try
        {
            const found = await searchUsers(text);
            if (searchId === latestSearch.current)
                setResults(found.filter((u) => u.id !== user?.id));
        }
        catch (err)
        {
            if (searchId !== latestSearch.current)
                return;
            setResults(null);
            setError(err instanceof Error ? err.message : "Search failed");
        }
    }

    function add(id: string)
    {
        onAdd(id);
        setResults(null);
        setQuery("");
    }

    return (
        <section className="space-y-2">
            <h3 className="font-bold">Add a friend</h3>
            <form onSubmit={search} className="flex gap-2">
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Username" aria-label="Search by username"
                    className="min-w-0 flex-1 rounded-control border border-line bg-canvas px-2 text-ink placeholder:text-faint" />
                <button type="submit" className={smallButton}>Search</button>
            </form>
            {error !== null && <p role="alert" className="text-live-soft">{error}</p>}
            {results !== null && results.length === 0 && <p className="text-muted">No users found</p>}
            {results !== null && results.length > 0 && (
                <ul className="space-y-1">
                    {results.map((found) => (
                        <li key={found.id} className="flex items-center gap-2">
                            <Link to={`/profile/${found.id}`} onClick={onClose} className="min-w-0 flex-1 truncate hover:underline">{found.username}</Link>
                            <button type="button" disabled={busy} onClick={() => add(found.id)} aria-label={`Add ${found.username}`} className={smallButton}>Add</button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
