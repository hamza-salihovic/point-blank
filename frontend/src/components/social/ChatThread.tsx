import { CHAT_MESSAGE_MAX_LENGTH, chatSendSchema, parseGameInvite } from "@pointblank/shared";
import { useEffect, useState, type SubmitEvent, type UIEvent } from "react";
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
            <div onScroll={onScroll} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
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
                        const mine = m.senderUserId === user?.id;
                        const inviteRoomId = parseGameInvite(m.content);
                        return (
                            <li key={m.id} className={mine ? "flex justify-end" : "flex justify-start"}>
                                <p className={`max-w-[85%] whitespace-pre-wrap break-words rounded-control px-2 py-1 ${mine ? "bg-live/15" : "bg-surface-2"}`}>
                                    {inviteRoomId === null
                                        ? m.content
                                        : mine
                                            ? "You sent a challenge"
                                            : <>{username} challenged you <button type="button" disabled={inRoomOrBusy} onClick={() => join(inviteRoomId)} aria-label={`Join ${username}'s game`} className={smallButton}>Join</button></>}
                                </p>
                            </li>
                        );
                    })}
                </ul>
            </div>
            {shownError !== null && <p role="alert" className="text-live-soft">{shownError}</p>}
            <form onSubmit={send} className="flex gap-2">
                <input value={draft} onChange={(e) => { setDraft(e.target.value); setFormError(null); }} maxLength={CHAT_MESSAGE_MAX_LENGTH} placeholder="Message" aria-label={`Message to ${username}`}
                    className="min-w-0 flex-1 rounded-control border border-line bg-canvas px-2 text-ink placeholder:text-faint" />
                <button type="submit" disabled={socketStatus !== "connected"} className={smallButton}>Send</button>
            </form>
        </div>
    );
}
