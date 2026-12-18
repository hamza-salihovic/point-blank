import { CHAT_HISTORY_PAGE_SIZE, parseGameInvite, type ChatMessagePayload, type PublicUser } from "@pointblank/shared";

// Without presence: someone who only shows up through a message has no loaded status
export type ChatPartner = Omit<PublicUser, "presence">;

export type ChatInvite =
{
    roomId: string;
    partner: ChatPartner;
    status: "creating" | "sending" | "failed";
    error: string | null;
};

export type ChatState =
{
    // The thread on screen: messages arriving for it are shown, all others mark their sender unread
    openPartnerId: string | null;
    // A fresh id per opening: a history response for an earlier opening, even of the same partner, is dropped
    openThreadId: string | null;
    // The open thread's messages, oldest first
    messages: ChatMessagePayload[];
    hasOlder: boolean;
    error: string | null;
    unread: string[];
    // A Challenge from asking for the room until the server delivers or refuses the invite message
    invite: ChatInvite | null;
    // The open thread's partner is typing right now
    partnerTyping: boolean;
};

export const initialChatState: ChatState =
{
    openPartnerId: null,
    openThreadId: null,
    messages: [],
    hasOlder: false,
    error: null,
    unread: [],
    invite: null,
    partnerTyping: false,
};

export type ChatAction =
    | { type: "thread_opened"; partnerId: string; threadId: string }
    | { type: "thread_closed" }
    // page comes newest first, as GET /api/chat/:userId sends it
    | { type: "history_loaded"; threadId: string; page: ChatMessagePayload[] }
    | { type: "history_failed"; threadId: string; message: string }
    | { type: "message_received"; message: ChatMessagePayload; myId: string }
    | { type: "error"; message: string }
    | { type: "reset" }
    | { type: "invite_requested"; roomId: string; partner: ChatPartner }
    | { type: "invite_sending"; roomId: string }
    | { type: "invite_cleared" }
    // The newest page again after a reconnect, newest first: the server doesn't resend what was missed
    | { type: "history_merged"; threadId: string; page: ChatMessagePayload[] }
    // A blocked user's messages are no longer wanted, read or not
    | { type: "unread_cleared"; partnerId: string }
    // A chat:typing pulse from partnerId, and its timer running out
    | { type: "typing_started"; partnerId: string }
    | { type: "typing_stopped" }
    // A chat:read receipt: these messages of mine were read at readAt
    | { type: "messages_read"; messageIds: string[]; readAt: string };

// The server's order: messages can share a timestamp, so the id breaks the tie
function compareMessages(a: ChatMessagePayload, b: ChatMessagePayload): number
{
    return Date.parse(a.createdAt) - Date.parse(b.createdAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Oldest first
function inOrder(messages: ChatMessagePayload[]): ChatMessagePayload[]
{
    return [...messages].sort(compareMessages);
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState
{
    switch (action.type)
    {
        case "thread_opened":
            return {
                ...state,
                openPartnerId: action.partnerId,
                openThreadId: action.threadId,
                messages: [],
                hasOlder: false,
                error: null,
                unread: state.unread.filter((id) => id !== action.partnerId),
                partnerTyping: false,
            };
        case "thread_closed":
            return {
                ...state,
                openPartnerId: null,
                openThreadId: null,
                messages: [],
                hasOlder: false,
                error: null,
                partnerTyping: false,
            };
        case "history_merged":
        {
            if (action.threadId !== state.openThreadId)
                return (state);
            const known = new Set(state.messages.map((m) => m.id));
            const missed = action.page.filter((m) => !known.has(m.id));
            // A full page means there can be more before it, even if the first load failed
            const fullPage = action.page.length === CHAT_HISTORY_PAGE_SIZE;
            const hasOlder = state.hasOlder || fullPage;
            // A full page whose oldest message is unknown can leave a gap after the shown messages: drop
            // those older ones so loadOlder fetches the gap from the page's oldest upwards
            const oldest = fullPage ? action.page[action.page.length - 1] : null;
            const kept = oldest !== null && !known.has(oldest.id)
                ? state.messages.filter((m) => compareMessages(m, oldest) > 0)
                : state.messages;
            // A receipt missed while offline: the page's readAt also goes onto messages already shown
            const refreshed = kept.map((m) =>
            {
                const readAt = m.readAt ?? action.page.find((p) => p.id === m.id)?.readAt;
                return readAt === m.readAt ? m : { ...m, readAt };
            });
            const readChanged = refreshed.some((m, i) => m !== kept[i]);
            if (missed.length === 0 && !readChanged && state.error === null && hasOlder === state.hasOlder)
                return (state);
            // Missed messages can be older than ones that arrived live after the reconnect
            return {
                ...state,
                messages: inOrder([...refreshed, ...missed]),
                hasOlder,
                error: null,
            };
        }
        case "history_loaded":
        {
            if (action.threadId !== state.openThreadId)
                return (state);
            // A message can arrive live while its page is loading: keep each id once
            const known = new Set(state.messages.map((m) => m.id));
            const page = action.page.filter((m) => !known.has(m.id));
            return {
                ...state,
                messages: inOrder([...page, ...state.messages]),
                hasOlder: action.page.length === CHAT_HISTORY_PAGE_SIZE,
                // This load worked, so an earlier failed one no longer applies
                error: null,
            };
        }
        case "message_received":
        {
            const { message, myId } = action;
            const partnerId = message.senderUserId === myId ? message.recipientUserId : message.senderUserId;
            if (message.system !== undefined)
            {
                if (partnerId !== state.openPartnerId || state.messages.some((m) => m.id === message.id))
                    return (state);
                return { ...state, messages: inOrder([...state.messages, message]) };
            }
            // The server stored and delivered my invite: nothing left to track, even if a refusal meant for another message got there first
            if (state.invite !== null && state.invite.status !== "creating" && message.senderUserId === myId && message.recipientUserId === state.invite.partner.id && parseGameInvite(message.content) === state.invite.roomId)
                return (chatReducer({ ...state, invite: null }, action));
            if (partnerId === state.openPartnerId)
            {
                if (state.messages.some((m) => m.id === message.id))
                    return (state);
                return {
                    ...state,
                    messages: inOrder([...state.messages, message]),
                    // My own message got through, so an earlier refusal no longer applies
                    error: message.senderUserId === myId ? null : state.error,
                    partnerTyping: message.senderUserId === myId ? state.partnerTyping : false,
                };
            }
            if (message.senderUserId === myId || state.unread.includes(partnerId))
                return (state);
            return {
                ...state,
                unread: [...state.unread, partnerId],
            };
        }
        case "history_failed":
            if (action.threadId !== state.openThreadId)
                return (state);
            return {
                ...state,
                error: action.message,
            };
        case "error":
            // chat:error doesn't say which message it refuses: while my invite is on its way, it's the invite's
            if (state.invite?.status === "sending")
                return { ...state, invite: { ...state.invite, status: "failed", error: action.message }};
            return {
                ...state,
                error: action.message,
            };
        case "invite_requested":
            return {
                ...state,
                invite: { roomId: action.roomId, partner: action.partner, status: "creating", error: null },
            };
        case "invite_sending":
            if (state.invite?.roomId !== action.roomId)
                return (state);
            return {
                ...state,
                invite: { ...state.invite, status: "sending", error: null },
            };
        case "invite_cleared":
            return {
                ...state,
                invite: null,
            };
        case "unread_cleared":
            return {
                ...state,
                unread: state.unread.filter((id) => id !== action.partnerId),
            };
        case "typing_started":
            // Only the open thread shows typing
            if (action.partnerId !== state.openPartnerId || state.partnerTyping)
                return (state);
            return { ...state, partnerTyping: true };
        case "typing_stopped":
            if (!state.partnerTyping)
                return (state);
            return { ...state, partnerTyping: false };
        case "messages_read":
        {
            if (!state.messages.some((m) => action.messageIds.includes(m.id) && m.readAt === undefined))
                return (state);
            return {
                ...state,
                messages: state.messages.map((m) => action.messageIds.includes(m.id) && m.readAt === undefined ? { ...m, readAt: action.readAt } : m),
            };
        }
        case "reset":
            return (initialChatState);
    }
}
