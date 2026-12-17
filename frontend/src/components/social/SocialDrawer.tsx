import { FriendsPanel } from "./FriendsPanel";
import type { ChatPartner } from "../../chat/ChatState";
import { useState } from "react";
import { ChatThread } from "./ChatThread";

type SocialDrawerProps =
{
    onClose: () => void;
};

export function SocialDrawer({ onClose }: SocialDrawerProps)
{
    const [chatPartner, setChatPartner] = useState<ChatPartner | null>(null);

    return (
        <aside aria-label="Friends and chat" className="fixed inset-0 z-20 flex flex-col bg-surface text-ink sm:static sm:z-auto sm:w-80 sm:border-l sm:border-line">
            <div className="flex items-center justify-between border-b border-line p-2.5">
                <h2 className="font-bold">Friends and chat</h2>
                <button type="button" onClick={onClose} aria-label="Close friends and chat" className="rounded-control px-2 text-muted hover:bg-ink/5 hover:text-ink">✕</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                {chatPartner !== null
                    ? <ChatThread partner={chatPartner} onBack={() => setChatPartner(null)} onClose={onClose} />
                    : <FriendsPanel onOpenChat={setChatPartner} onClose={onClose} />}
            </div>
        </aside>
    );
}
