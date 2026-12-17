import { CHAT_CONVERSATION_CAP, CHAT_MESSAGE_MAX_LENGTH, chatSendSchema, parseGameInvite, type ChatSystemPayload } from "@pointblank/shared";
import { useEffect, useRef, useState, type SubmitEvent, type UIEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { useChat } from "../../chat/ChatContext";
import type { ChatPartner } from "../../chat/ChatState";
import { fetchChatHistory } from "../../hooks/chat";
import { socket } from "../../socket/socket";
import { useSocketStatus } from "../../socket/SocketContext";
import { useGame } from "../../game/GameContext";
import { blockUser } from "../../hooks/friends";
import { usePublicUsers } from "../../hooks/usePublicUsers";
import { usePresence } from "../../hooks/usePresence";
import { PresenceDot } from "../ui/PresenceDot";

const smallButton = "rounded-control border border-line px-2 text-sm text-ink hover:bg-ink/5 disabled:opacity-40";

function matchLine(system: ChatSystemPayload, myId: string, partnerId: string, partnerName: string): string
{
    if (system.type === "match_start")
        return ("Match started");
    const result = system.result;
    if (result.kind === "terminated")
        return ("Match stopped without a winner");
    const loserId = result.winnerId === myId ? partnerId : myId;
    const score = `${result.roundWins[result.winnerId] ?? 0}-${result.roundWins[loserId] ?? 0}`;
    const won = result.winnerId === myId ? `You won ${score}` : `${partnerName} won ${score}`;
    return (result.kind === "forfeit" ? `${won} by forfeit` : won);
}

type ChatThreadProps =
{
    partner: ChatPartner;
    onBack: () => void;
    onClose: () => void;
};

export function ChatThread({ partner, onBack, onClose }: ChatThreadProps)
{
    const { state, dispatch, challenge } = useChat();
    const { user } = useAuth();
    const socketStatus = useSocketStatus();
    const [draft, setDraft] = useState("");
    const [formError, setFormError] = useState<string | null>(null);
    const [loadingOlder, setLoadingOlder] = useState(false);
    const { state: game, dispatch: gameDispatch } = useGame();
    const navigate = useNavigate();
    // A row under "Other messages" can be opened before its name has loaded
    const { presence, revision, seed } = usePresence();
    const profile = usePublicUsers([partner.id], revision, seed)[partner.id];
    const username = profile?.username ?? partner.username;
    const snapshot = presence[partner.id];
    const [blocking, setBlocking] = useState(false);
    // When the last typing pulse went out: at most one a second
    const lastPulseRef = useRef(0);
    // Incoming messages already reported read, so the next message doesn't report them again
    const reportedRef = useRef(new Set<string>());
    // The scrolling message list: only rows visible inside it count as read
    const listRef = useRef<HTMLDivElement>(null);

    useEffect(() =>
    {
        const threadId = crypto.randomUUID();
        dispatch({ type: "thread_opened", partnerId: partner.id, threadId });
        fetchChatHistory(partner.id)
            .then((page) => dispatch({ type: "history_loaded", threadId, page }))
            .catch((e: unknown) => dispatch({ type: "history_failed", threadId, message: e instanceof Error ? e.message : "Could not load the messages" }));
        // Every connect after this point is a reconnect, and nothing replays the messages sent in between
        function onReconnect()
        {
            fetchChatHistory(partner.id)
                .then((page) => dispatch({ type: "history_merged", threadId, page }))
                .catch((e: unknown) => dispatch({ type: "history_failed", threadId, message: e instanceof Error ? e.message : "Could not load new messages" }));
        }
        socket.on("connect", onReconnect);
        return () =>
        {
            socket.off("connect", onReconnect);
            dispatch({ type: "thread_closed" });
        };
    }, [partner.id, dispatch]);

    // A report sent while the connection dropped may be lost: report again after a reconnect
    useEffect(() =>
    {
        if (socketStatus === "connected")
            reportedRef.current.clear();
    }, [socketStatus]);

    useEffect(() =>
    {
        const list = listRef.current;
        if (list === null)
            return;
        // Ids of message rows on screen right now, kept up to date by the observer
        const visible = new Set<string>();
        function report()
        {
            if (socketStatus !== "connected" || document.visibilityState !== "visible" || !document.hasFocus())
                return;
            const ids = state.messages
                .filter((m) => m.senderUserId === partner.id && m.system === undefined && m.readAt === undefined && visible.has(m.id) && !reportedRef.current.has(m.id))
                .map((m) => m.id)
                .slice(-CHAT_CONVERSATION_CAP);
            if (ids.length === 0)
                return;
            ids.forEach((id) => reportedRef.current.add(id));
            socket.emit("chat:read", { senderUserId: partner.id, messageIds: ids });
        }
        // Scrolling moves rows in and out of view; the browser reports each change here
        const observer = new IntersectionObserver((entries) =>
        {
            for (const entry of entries)
            {
                const id = entry.target.getAttribute("data-message-id");
                if (id === null)
                    continue;
                if (entry.isIntersecting)
                    visible.add(id);
                else
                    visible.delete(id);
            }
            report();
        }, { root: list });
        list.querySelectorAll("[data-message-id]").forEach((row) => observer.observe(row));
        // Coming back to the window counts as reading what arrived meanwhile
        window.addEventListener("focus", report);
        document.addEventListener("visibilitychange", report);
        return () =>
        {
            observer.disconnect();
            window.removeEventListener("focus", report);
            document.removeEventListener("visibilitychange", report);
        };
    }, [state.messages, socketStatus, partner.id]);

    function onChallenge()
    {
        challenge(partner);
        navigate("/lobby");
        onClose();
    }

    // Opening a non-friend's message removes their row under "Other messages", and its Block button with it
    async function onBlock()
    {
        setBlocking(true);
        try
        {
            await blockUser(partner.id);
            onBack();
        }
        catch (e)
        {
            setFormError(e instanceof Error ? e.message : "Could not block this user");
            setBlocking(false);
        }
    }

    function join(roomId: string)
    {
        gameDispatch({ type: "lobby_request" });
        socket.emit("lobby:join_room", { roomId });
        navigate("/lobby");
        onClose();
    }

    async function loadOlder()
    {
        const threadId = state.openThreadId;
        if (loadingOlder || !state.hasOlder || state.messages.length === 0 || threadId === null)
            return;
        setLoadingOlder(true);
        try
        {
            const page = await fetchChatHistory(partner.id, state.messages[0].id);
            dispatch({ type: "history_loaded", threadId, page });
        }
        catch (e)
        {
            dispatch({ type: "history_failed", threadId, message: e instanceof Error ? e.message : "Could not load older messages" });
        }
        finally
        {
            setLoadingOlder(false);
        }
    }

    function onScroll(e: UIEvent<HTMLDivElement>)
    {
        const list = e.currentTarget;
        // Reversed, scrollTop is 0 at the bottom and turns negative going up: this is the distance to the top
        if (list.scrollHeight - list.clientHeight + list.scrollTop < 40)
            void loadOlder();
    }

    function onDraftChange(value: string)
    {
        setDraft(value);
        setFormError(null);
        const now = Date.now() ;
        if (value.trim() === "" || socketStatus !== "connected" || now - lastPulseRef.current < 1000)
            return;
        lastPulseRef.current = now;
        socket.volatile.emit("chat:typing", { recipientUserId: partner.id });
    }

    function send(e: SubmitEvent<HTMLFormElement>)
    {
        e.preventDefault();
        if (draft.trim() === "")
            return;
        const result = chatSendSchema.safeParse({ recipientUserId: partner.id, content: draft });
        if (!result.success)
        {
            setFormError(result.error.issues[0].message);
            return;
        }
        setFormError(null);
        socket.emit("chat:send", result.data);
        setDraft("");
    }

    const shownError = formError ?? state.error;
    // "Seen" goes under my newest message the partner has read
    const lastSeenId = [...state.messages].reverse().find((m) => m.senderUserId === user?.id && m.system === undefined && m.readAt !== undefined)?.id;
    const inRoomOrBusy = socketStatus !== "connected" || game.pending || game.roomId !== null;
    return (
        <div className="flex h-full flex-col gap-2">
            <div className="flex items-center gap-2">
                <button type="button" onClick={onBack} aria-label="Back to friends" className={smallButton}>←</button>
                {snapshot && <PresenceDot status={snapshot.status} />}
                <Link to={`/profile/${partner.id}`} onClick={onClose} className="min-w-0 flex-1 truncate font-bold hover:underline">{username}</Link>
                <button type="button" disabled={inRoomOrBusy} onClick={onChallenge} className={smallButton}>Challenge</button>
                <button type="button" disabled={blocking} onClick={onBlock} aria-label={`Block ${username}`} className={smallButton}>Block</button>
            </div>
            {/* Reversed, so the newest message starts in view and older ones load in above without moving it */}
            <div ref={listRef} onScroll={onScroll} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
                <ul className="space-y-1">
                    {state.hasOlder && (
                        <li className="text-center">
                            <button type="button" disabled={loadingOlder} onClick={() => void loadOlder()} className={smallButton}>
                                {loadingOlder ? "Loading..." : "Load older messages"}
                            </button>
                        </li>
                    )}
                    {state.messages.map((m) =>
                    {
                        if (m.system !== undefined && user !== null)
                            return (<li key={m.id} className="py-1 text-center text-sm text-faint">{matchLine(m.system, user.id, partner.id, username)}</li>);
                        const mine = m.senderUserId === user?.id;
                        const inviteRoomId = parseGameInvite(m.content);
                        return (
                            <li key={m.id} data-message-id={m.id} className={mine ? "flex flex-col items-end" : "flex flex-col items-start"}>
                                <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-control px-2 py-1 ${mine ? "bg-live/15" : "bg-surface-2"}`}>
                                    {inviteRoomId === null
                                        ? m.content
                                        : mine
                                            ? "You sent a challenge"
                                            : <>{username} challenged you <button type="button" disabled={inRoomOrBusy} onClick={() => join(inviteRoomId)} aria-label={`Join ${username}'s game`} className={smallButton}>Join</button></>}
                                </p>
                                {m.id === lastSeenId && <span className="text-xs text-faint">Seen</span>}
                            </li>
                        );
                    })}
                </ul>
            </div>
            {state.partnerTyping && <p className="text-sm text-faint">{username} is typing...</p>}
            {shownError !== null && <p role="alert" className="text-live-soft">{shownError}</p>}
            <form onSubmit={send} className="flex gap-2">
                <input value={draft} onChange={(e) => onDraftChange(e.target.value)} maxLength={CHAT_MESSAGE_MAX_LENGTH} placeholder="Message" aria-label={`Message to ${username}`}
                    className="min-w-0 flex-1 rounded-control border border-line bg-canvas px-2 text-ink placeholder:text-faint" />
                <button type="submit" disabled={socketStatus !== "connected"} className={smallButton}>Send</button>
            </form>
        </div>
    );
}
