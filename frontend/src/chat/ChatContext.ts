import { createContext, useContext, type Dispatch } from "react";
import type { ChatAction, ChatPartner, ChatState } from "./ChatState";

type ChatContextValue =
{
    state: ChatState;
    dispatch: Dispatch<ChatAction>;
    // Creates a room and invites partner to it once it exists
    challenge: (partner: ChatPartner) => void;
    // Sends a refused invite again
    retryInvite: () => void;
};

export const ChatContext = createContext<ChatContextValue | null>(null);

export function useChat()
{
    const ctx = useContext(ChatContext);
    if (ctx === null)
        throw new Error("useChat must be used inside <ChatProvider>");
    return (ctx);
}
