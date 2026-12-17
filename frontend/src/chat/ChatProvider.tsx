import { formatGameInvite } from "@pointblank/shared";
import { useEffect, useReducer, useRef, type ReactNode } from "react";
import { useAuth } from "../auth/AuthContext";
import { parsePayload } from "../socket/EventParsing";
import { socket } from "../socket/socket";
import { ChatContext } from "./ChatContext";
import { useGame } from "../game/GameContext";
import { chatReducer, initialChatState, type ChatInvite, type ChatPartner } from "./ChatState";

export function ChatProvider({ children }: { children: ReactNode })
{
    const [state, dispatch] = useReducer(chatReducer, initialChatState);
    const { user } = useAuth();
    const userId = user?.id ?? null;
    const { dispatch: gameDispatch } = useGame();
    // The socket handlers below are set up once, so they read the invite from here instead of from state
    const inviteRef = useRef<ChatInvite | null>(null);

    useEffect(() =>
    {
        inviteRef.current = state.invite;
    }, [state.invite]);

    useEffect(() =>
    {
        if (userId === null)
            return;
        const myId = userId;
        function onMessage(raw: unknown)
        {
            const payload = parsePayload("chat:message", raw);
            if (payload === null)
                return;
            dispatch({ type: "message_received", message: payload, myId });
        }
        function onError(raw: unknown)
        {
            const payload = parsePayload("chat:error", raw);
            if (payload === null)
                return;
            dispatch({ type: "error", message: payload.message });
        }
        function onRoomCreated(raw: unknown)
        {
            const payload = parsePayload("lobby:room_created", raw);
            const invite = inviteRef.current;
            if (payload === null || invite?.status !== "creating" || invite.roomId !== payload.roomId)
                return;
            socket.emit("chat:send", { recipientUserId: invite.partner.id, content: formatGameInvite(invite.roomId) });
            dispatch({ type: "invite_sending", roomId: invite.roomId });
        }
        function onLobbyError()
        {
            // The room wasn't created: the Lobby shows why, and there's nothing to invite to
            if (inviteRef.current?.status === "creating")
                dispatch({ type: "invite_cleared" });
        }
        function onRoomLeft()
        {
            dispatch({ type: "invite_cleared" });
        }
        socket.on("chat:message", onMessage);
        socket.on("chat:error", onError);
        socket.on("lobby:room_created", onRoomCreated);
        socket.on("lobby:error", onLobbyError);
        socket.on("lobby:room_left", onRoomLeft);
        return () =>
        {
            socket.off("chat:message", onMessage);
            socket.off("chat:error", onError);
            socket.off("lobby:room_created", onRoomCreated);
            socket.off("lobby:error", onLobbyError);
            socket.off("lobby:room_left", onRoomLeft);
            dispatch({ type: "reset" });
        };
    }, [userId]);

    function challenge(partner: ChatPartner)
    {
        const roomId = "inv-" + crypto.randomUUID().replaceAll("-", "").slice(0, 12);
        inviteRef.current = { roomId, partner, status: "creating", error: null };
        dispatch({ type: "invite_requested", roomId, partner });
        gameDispatch({ type: "lobby_request" });
        socket.emit("lobby:create_room", { roomId });
    }

    function retryInvite()
    {
        const invite = inviteRef.current;
        if (invite?.status !== "failed")
            return;
        socket.emit("chat:send", { recipientUserId: invite.partner.id, content: formatGameInvite(invite.roomId) });
        dispatch({ type: "invite_sending", roomId: invite.roomId });
    }

    return (
        <ChatContext value={{ state, dispatch, challenge, retryInvite }}>
            {children}
        </ChatContext>
    );
}
