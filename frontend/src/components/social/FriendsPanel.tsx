import type { FriendData, PresenceStatus } from "@pointblank/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { acceptFriendRequest, blockUser, fetchFriends, removeFriend, sendFriendRequest, unblockUser } from "../../hooks/friends";
import { AddFriend } from "./AddFriend";
import { useChat } from "../../chat/ChatContext";
import type { ChatPartner } from "../../chat/ChatState";
import { usePublicUsers } from "../../hooks/usePublicUsers";
import { usePresence } from "../../hooks/usePresence";
import { PresenceDot } from "../ui/PresenceDot";

const smallButton = "rounded-control border border-line px-2 text-sm text-ink hover:bg-ink/5 disabled:opacity-40";
// No server event says when a friendship changes, so the open drawer checks again this often
const FRIENDS_REFRESH_MS = 5000;

type UserRowProps =
{
    user: ChatPartner;
    children: ReactNode;
    // Set: the name opens the chat instead of the profile
    onOpen?: () => void;
    status?: PresenceStatus;
    unread?: boolean;
    // The profile opens behind the drawer on a phone, so the link closes it
    onClose: () => void;
};

function UserRow({ user, children, onOpen, unread, status, onClose }: UserRowProps)
{
    return (
        <li className="flex items-center gap-2">
            {status && <PresenceDot status={status} />}
            {onOpen !== undefined
                ? <button type="button" onClick={onOpen} aria-label={`Chat with ${user.username}`} className="min-w-0 flex-1 truncate text-left hover:underline">{user.username}</button>
                : <Link to={`/profile/${user.id}`} onClick={onClose} className="min-w-0 flex-1 truncate hover:underline">{user.username}</Link>}
            {unread && (
                <span className="size-2 shrink-0 rounded-full bg-live">
                    <span className="sr-only">New messages</span>
                </span>
            )}
            {children}
        </li>
    );
}

type FriendsPanelProps =
{
    onOpenChat: (user: ChatPartner) => void;
    onClose: () => void;
};

export function FriendsPanel({ onOpenChat, onClose }: FriendsPanelProps)
{
    const { presence, revision, seed } = usePresence();
    const [data, setData] = useState<FriendData | null>(null);
    // Seperate, so a successful poll can't wipe the reason an action failed
    const [loadError, setLoadError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [version, setVersion] = useState(0);
    // A slow response would otherwise be cancelled by the next poll, again and again
    const loading = useRef(false);
    const { state: chat, dispatch } = useChat();

    // Blocking doesn't go through the chat state, so the friends list tells it: otherwise the header dot stays on with no row to clear it
    useEffect(() =>
    {
        for (const user of data?.blocked ?? [])
        {
            if (chat.unread.includes(user.id))
                dispatch({ type: "unread_cleared", partnerId: user.id });
        }
    }, [data, chat.unread, dispatch]);

    useEffect(() =>
    {
        let cancelled = false;
        loading.current = true;
        fetchFriends()
            .then((friends) =>
            {
                if (!cancelled)
                {
                    setData(friends);
                    seed(friends.friends);
                    setLoadError(null);
                }
            })
            .catch((e: unknown) =>
            {
                if (!cancelled)
                    setLoadError(e instanceof Error ? e.message : "Could not load your friends");
            })
            .finally(() =>
            {
                if (!cancelled)
                    loading.current = false;
            });
        return () =>
        {
            cancelled = true;
        };
    }, [version, revision, seed]);

    useEffect(() =>
    {
        const timer = setInterval(() =>
        {
            if (!document.hidden && !loading.current)
                setVersion((v) => v + 1);
        }, FRIENDS_REFRESH_MS);
        return () => clearInterval(timer);
    }, []);

    async function run(action: () => Promise<void>)
    {
        setBusy(true);
        setActionError(null);
        try
        {
            await action();
            setVersion((v) => v + 1);
        }
        catch (e)
        {
            setActionError(e instanceof Error ? e.message : "Something went wrong");
        }
        finally
        {
            setBusy(false);
        }
    }

    // Chat doesn't need a friendship: unread messages from anyone else still need a row to open them from
    const otherUnread = data === null ? [] : chat.unread.filter((id) => !data.friends.some((friend) => friend.id === id));
    const others = usePublicUsers(otherUnread, revision, seed);
    const shownError = actionError ?? loadError;

    if (data === null)
        return (shownError !== null ? <p role="alert" className="text-live-soft">{shownError}</p> : <p className="text-muted">Loading...</p>);
    return (
        <div className="space-y-4">
            {shownError !== null && <p role="alert" className="text-live-soft">{shownError}</p>}
            <AddFriend busy={busy} onAdd={(id) => run(() => sendFriendRequest(id))} onClose={onClose} />
            {data.incoming.length > 0 && (
                <section>
                    <h3 className="font-bold">Requests</h3>
                    <ul className="space-y-1">
                        {data.incoming.map((user) => (
                            <UserRow key={user.id} onClose={onClose} user={user}>
                                <button type="button" disabled={busy} onClick={() => run(() => acceptFriendRequest(user.id))} aria-label={`Accept ${user.username}`} className={smallButton}>Accept</button>
                                <button type="button" disabled={busy} onClick={() => run(() => removeFriend(user.id))} aria-label={`Decline ${user.username}`} className={smallButton}>Decline</button>
                                <button type="button" disabled={busy} onClick={() => run(() => blockUser(user.id))} aria-label={`Block ${user.username}`} className={smallButton}>Block</button>
                            </UserRow>
                        ))}
                    </ul>
                </section>
            )}
            {otherUnread.length > 0 && (
                <section>
                    <h3 className="font-bold">Other messages</h3>
                    <ul className="space-y-1">
                        {otherUnread.map((id) =>
                        {
                            const user = { id, username: others[id]?.username ?? "Someone", avatarUrl: null };
                            return (
                                <UserRow key={id} user={user} status={presence[id]?.status} onOpen={() => onOpenChat(user)} unread onClose={onClose}>
                                    <button type="button" disabled={busy} onClick={() => run(() => blockUser(id))} aria-label={`Block ${user.username}`} className={smallButton}>Block</button>
                                </UserRow>
                            );
                        })}
                    </ul>
                </section>
            )}
            <section>
                <h3 className="font-bold">Friends</h3>
                {data.friends.length === 0 && <p className="text-muted">No friends yet</p>}
                <ul className="space-y-1">
                    {data.friends.map((user) => (
                        <UserRow key={user.id} user={user} status={presence[user.id]?.status} onOpen={() => onOpenChat(user)} unread={chat.unread.includes(user.id)} onClose={onClose}>
                            <button type="button" disabled={busy} onClick={() => run(() => removeFriend(user.id))} aria-label={`Remove ${user.username}`} className={smallButton}>Remove</button>
                            <button type="button" disabled={busy} onClick={() => run(() => blockUser(user.id))} aria-label={`Block ${user.username}`} className={smallButton}>Block</button>
                        </UserRow>
                    ))}
                </ul>
            </section>
            {data.outgoing.length > 0 && (
                <section>
                    <h3 className="font-bold">Sent</h3>
                    <ul className="space-y-1">
                        {data.outgoing.map((user) => (
                            <UserRow key={user.id} user={user} onClose={onClose}>
                                <button type="button" disabled={busy} onClick={() => run(() => removeFriend(user.id))} aria-label={`Cancel request to ${user.username}`} className={smallButton}>Cancel</button>
                            </UserRow>
                        ))}
                    </ul>
                </section>
            )}
            {data.blocked.length > 0 && (
                <section>
                    <h3 className="font-bold">Blocked</h3>
                    <ul className="space-y-1">
                        {data.blocked.map((user) => (
                            <UserRow key={user.id} user={user} onClose={onClose}>
                                <button type="button" disabled={busy} onClick={() => run(() => unblockUser(user.id))} aria-label={`Unblock ${user.username}`} className={smallButton}>Unblock</button>
                            </UserRow>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
