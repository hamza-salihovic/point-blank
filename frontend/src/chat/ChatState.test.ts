import { CHAT_HISTORY_PAGE_SIZE, formatGameInvite, type ChatMessagePayload } from "@pointblank/shared";
import { describe, expect, it } from "vitest";
import { chatReducer, initialChatState, type ChatPartner } from "./ChatState";

const ME = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";
const CAROL = "33333333-3333-4333-8333-333333333333";

// Message number n between sender and recipient; ids end in n so they stay unique and readable
function message(n: number, senderUserId: string, recipientUserId: string): ChatMessagePayload
{
    return {
        id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
        senderUserId,
        recipientUserId,
        content: `message ${n}`,
        createdAt: new Date(Date.UTC(2026, 11, 14, 12, 0, n)).toISOString(),
    };
}

// Each opening of a thread gets its own id, as ChatThread makes one per opening
const BOB_THREAD = "bob-thread";
const bobThread = chatReducer(initialChatState, { type: "thread_opened", partnerId: BOB, threadId: BOB_THREAD });

describe("chatReducer: history (#35)", () => {
    it("shows a page newest first as oldest first", () => {
        const page = [message(3, BOB, ME), message(2, ME, BOB), message(1, BOB, ME)];
        const next = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page });

        expect(next.messages.map((m) => m.content)).toEqual(["message 1", "message 2", "message 3"]);
        expect(next.hasOlder).toBe(false);
    });

    it("puts an older page above and keeps each message once", () => {
        const first = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: [message(4, BOB, ME), message(3, ME, BOB)] });
        const next = chatReducer(first, { type: "history_loaded", threadId: BOB_THREAD, page: [message(3, ME, BOB), message(2, BOB, ME)] });

        expect(next.messages.map((m) => m.content)).toEqual(["message 2", "message 3", "message 4"]);
    });

    it("expects older messages after a full page", () => {
        const page = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(CHAT_HISTORY_PAGE_SIZE - i, BOB, ME));
        const next = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page });

        expect(next.hasOlder).toBe(true);
    });

    it("drops a page that arrives after its thread was left", () => {
        const carolThread = chatReducer(bobThread, { type: "thread_opened", partnerId: CAROL, threadId: "carol-thread" });
        const next = chatReducer(carolThread, { type: "history_loaded", threadId: BOB_THREAD, page: [message(1, BOB, ME)] });

        expect(next).toBe(carolThread);
    });

    it("drops an older page and its error from before an account switch, even for the same partner (#127 review)", () => {
        // Alice scrolls up in Bob's thread, then switches to Carol, who opens Bob's thread before Alice's page arrives
        const carolSwitch = chatReducer(chatReducer(bobThread, { type: "thread_closed" }), { type: "reset" });
        const carolBobThread = chatReducer(carolSwitch, { type: "thread_opened", partnerId: BOB, threadId: "carol-bob-thread" });
        const carolHistory = chatReducer(carolBobThread, { type: "history_loaded", threadId: "carol-bob-thread", page: [message(1, BOB, CAROL)] });
        const alicePage = chatReducer(carolHistory, { type: "history_loaded", threadId: BOB_THREAD, page: [message(3, BOB, ME), message(2, ME, BOB)] });
        const aliceError = chatReducer(alicePage, { type: "history_failed", threadId: BOB_THREAD, message: "Could not load older messages" });

        expect(aliceError).toBe(carolHistory);
        expect(aliceError.messages.map((m) => m.content)).toEqual(["message 1"]);
        expect(aliceError.error).toBeNull();
    });

    it("sorts in the messages missed during a reconnect, keeps each once and keeps hasOlder (#127 review)", () => {
        // A full page of messages 1 to 50, then message 53 arrives live while 51 and 52 were missed offline
        const page = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(CHAT_HISTORY_PAGE_SIZE - i, BOB, ME));
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page });
        const live = chatReducer(loaded, { type: "message_received", message: message(53, ME, BOB), myId: ME });
        const merged = chatReducer(live, { type: "history_merged", threadId: BOB_THREAD, page: [message(53, ME, BOB), message(52, BOB, ME), message(51, BOB, ME), message(50, BOB, ME)] });

        expect(merged.messages.slice(-4).map((m) => m.content)).toEqual(["message 50", "message 51", "message 52", "message 53"]);
        expect(merged.messages).toHaveLength(53);
        expect(merged.hasOlder).toBe(true);
    });

    it("drops shown messages before a reconnect gap so loadOlder reloads them (#158)", () => {
        const first = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(CHAT_HISTORY_PAGE_SIZE - i, BOB, ME));
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: first });
        // 51 to 110 were missed while offline, so the newest full page starts at 61
        const refreshed = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(110 - i, BOB, ME));
        const merged = chatReducer(loaded, { type: "history_merged", threadId: BOB_THREAD, page: refreshed });

        expect(merged.messages.map((m) => m.content)).toEqual(Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => `message ${61 + i}`));
        expect(merged.hasOlder).toBe(true);
    });

    it("keeps the shown messages when a full reconnect page overlaps them (#158)", () => {
        const first = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(CHAT_HISTORY_PAGE_SIZE - i, BOB, ME));
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: first });
        // 20 missed: the newest full page is 21 to 70, whose oldest is already shown
        const refreshed = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(70 - i, BOB, ME));
        const merged = chatReducer(loaded, { type: "history_merged", threadId: BOB_THREAD, page: refreshed });

        expect(merged.messages.map((m) => m.content)).toEqual(Array.from({ length: 70 }, (_, i) => `message ${1 + i}`));
        expect(merged.hasOlder).toBe(true);
    });

    it("ignores a reconnect page with nothing new or for an earlier opening", () => {
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: [message(2, BOB, ME), message(1, ME, BOB)] });

        expect(chatReducer(loaded, { type: "history_merged", threadId: BOB_THREAD, page: [message(2, BOB, ME)] })).toBe(loaded);
        expect(chatReducer(loaded, { type: "history_merged", threadId: "old-thread", page: [message(3, BOB, ME)] })).toBe(loaded);
    });

    it("shows a failed load for the open thread", () => {
        const next = chatReducer(bobThread, { type: "history_failed", threadId: BOB_THREAD, message: "Could not load the messages" });

        expect(next.error).toBe("Could not load the messages");
    });

    it("clears a failed load once a later load or reconnect works, even with nothing new (#127 review)", () => {
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: [message(2, BOB, ME), message(1, ME, BOB)] });
        const failed = chatReducer(loaded, { type: "history_failed", threadId: BOB_THREAD, message: "Failed to fetch" });
        const older = chatReducer(failed, { type: "history_loaded", threadId: BOB_THREAD, page: [] });
        const merged = chatReducer(failed, { type: "history_merged", threadId: BOB_THREAD, page: [message(2, BOB, ME), message(1, ME, BOB)] });

        expect(older.error).toBeNull();
        expect(merged.error).toBeNull();
        expect(merged.messages).toEqual(loaded.messages);
    });

    it("expects older messages when a reconnect brings a full page after the first load failed (#127 review)", () => {
        const failed = chatReducer(bobThread, { type: "history_failed", threadId: BOB_THREAD, message: "Failed to fetch" });
        const page = Array.from({ length: CHAT_HISTORY_PAGE_SIZE }, (_, i) => message(CHAT_HISTORY_PAGE_SIZE - i, BOB, ME));
        const merged = chatReducer(failed, { type: "history_merged", threadId: BOB_THREAD, page });

        expect(merged.messages).toHaveLength(CHAT_HISTORY_PAGE_SIZE);
        expect(merged.messages[0].content).toBe("message 1");
        expect(merged.hasOlder).toBe(true);
        expect(merged.error).toBeNull();
    });

    it("orders messages from the same millisecond by id, as the server does (#127 review)", () => {
        // Two sends that the server stored at the same time, delivered live the other way round
        const first = message(5, ME, BOB);
        const second = { ...message(6, BOB, ME), createdAt: first.createdAt };
        const live = chatReducer(chatReducer(bobThread, { type: "message_received", message: second, myId: ME }), { type: "message_received", message: first, myId: ME });
        const merged = chatReducer(bobThread, { type: "history_merged", threadId: BOB_THREAD, page: [first, second] });
        const loaded = chatReducer(bobThread, { type: "history_loaded", threadId: BOB_THREAD, page: [first, second] });

        for (const state of [live, merged, loaded])
            expect(state.messages.map((m) => m.content)).toEqual(["message 5", "message 6"]);
    });
});

describe("chatReducer: live messages and unread marks (#35)", () => {
    it("appends a message for the open thread, mine or theirs, once", () => {
        const theirs = chatReducer(bobThread, { type: "message_received", message: message(1, BOB, ME), myId: ME });
        const mine = chatReducer(theirs, { type: "message_received", message: message(2, ME, BOB), myId: ME });
        const again = chatReducer(mine, { type: "message_received", message: message(2, ME, BOB), myId: ME });

        expect(again.messages.map((m) => m.content)).toEqual(["message 1", "message 2"]);
        expect(again.unread).toEqual([]);
    });

    it("marks the sender unread once when their thread is closed", () => {
        const first = chatReducer(initialChatState, { type: "message_received", message: message(1, BOB, ME), myId: ME });
        const second = chatReducer(first, { type: "message_received", message: message(2, BOB, ME), myId: ME });

        expect(second.unread).toEqual([BOB]);
        expect(second.messages).toEqual([]);
    });

    it("never marks my own message from another tab unread", () => {
        const next = chatReducer(initialChatState, { type: "message_received", message: message(1, ME, BOB), myId: ME });

        expect(next.unread).toEqual([]);
    });

    it("marks another partner while a thread is open", () => {
        const next = chatReducer(bobThread, { type: "message_received", message: message(1, CAROL, ME), myId: ME });

        expect(next.unread).toEqual([CAROL]);
        expect(next.messages).toEqual([]);
    });

    it("clears only that partner's mark when their thread opens", () => {
        const bob = chatReducer(initialChatState, { type: "message_received", message: message(1, BOB, ME), myId: ME });
        const both = chatReducer(bob, { type: "message_received", message: message(2, CAROL, ME), myId: ME });
        const next = chatReducer(both, { type: "thread_opened", partnerId: BOB, threadId: "bob-thread-2" });

        expect(next.unread).toEqual([CAROL]);
    });

    it("clears a refusal once my next message gets through, not when the partner writes", () => {
        const refused = chatReducer(bobThread, { type: "error", message: "You are sending messages too fast" });
        const theirs = chatReducer(refused, { type: "message_received", message: message(1, BOB, ME), myId: ME });
        const mine = chatReducer(theirs, { type: "message_received", message: message(2, ME, BOB), myId: ME });

        expect(theirs.error).toBe("You are sending messages too fast");
        expect(mine.error).toBeNull();
    });

    it("keeps unread marks when a thread closes, and clears everything on reset", () => {
        const marked = chatReducer(bobThread, { type: "message_received", message: message(1, CAROL, ME), myId: ME });
        const closed = chatReducer(marked, { type: "thread_closed" });

        expect(closed.unread).toEqual([CAROL]);
        expect(closed.openPartnerId).toBeNull();
        expect(chatReducer(closed, { type: "reset" })).toEqual(initialChatState);
    });

    it("clears only the blocked user's unread mark, without opening a thread (#127 review)", () => {
        const fromCarol = chatReducer(initialChatState, { type: "message_received", message: message(1, CAROL, ME), myId: ME });
        const both = chatReducer(fromCarol, { type: "message_received", message: message(2, BOB, ME), myId: ME });
        const blocked = chatReducer(both, { type: "unread_cleared", partnerId: CAROL });

        expect(blocked.unread).toEqual([BOB]);
        expect(blocked.openPartnerId).toBeNull();
    });
});

describe("chatReducer: a Challenge's invite (#127 review)", () => {
    const ROOM = "inv-0123456789ab";
    const bob: ChatPartner = { id: BOB, username: "bob", avatarUrl: null };
    const creating = chatReducer(initialChatState, { type: "invite_requested", roomId: ROOM, partner: bob });
    const sending = chatReducer(creating, { type: "invite_sending", roomId: ROOM });
    const invite = { ...message(9, ME, BOB), content: formatGameInvite(ROOM) };

    it("waits for the room, then for the server to deliver the invite", () => {
        expect(creating.invite).toEqual({ roomId: ROOM, partner: bob, status: "creating", error: null });
        expect(chatReducer(creating, { type: "invite_sending", roomId: "inv-other" })).toBe(creating);
        expect(sending.invite?.status).toBe("sending");
    });

    it("is done once my invite message comes back, and only that one", () => {
        const chatted = chatReducer(sending, { type: "message_received", message: message(8, ME, BOB), myId: ME });
        const delivered = chatReducer(chatted, { type: "message_received", message: invite, myId: ME });

        expect(chatted.invite?.status).toBe("sending");
        expect(delivered.invite).toBeNull();
        expect(delivered.unread).toEqual([]);
    });

    it("fails on a refusal while sending, and sends again on retry", () => {
        const refused = chatReducer(sending, { type: "error", message: "You are sending messages too fast" });
        const retried = chatReducer(refused, { type: "invite_sending", roomId: ROOM });

        expect(refused.invite).toEqual({ roomId: ROOM, partner: bob, status: "failed", error: "You are sending messages too fast" });
        expect(retried.invite).toEqual({ roomId: ROOM, partner: bob, status: "sending", error: null });
    });

    it("ignores a refusal before the room exists, and is cleared on leave or logout", () => {
        const refused = chatReducer(creating, { type: "error", message: "You are sending messages too fast" });

        expect(refused.invite?.status).toBe("creating");
        expect(chatReducer(refused, { type: "invite_cleared" }).invite).toBeNull();
        expect(chatReducer(sending, { type: "reset" }).invite).toBeNull();
    });

    it("survives closing the thread it was started from", () => {
        const opened = chatReducer(creating, { type: "thread_opened", partnerId: BOB, threadId: "challenge-thread" });

        expect(chatReducer(opened, { type: "thread_closed" }).invite?.status).toBe("creating");
    });

    it("keeps a refusal while sending out of the open thread, which may be someone else's", () => {
        // Retrying Bob's invite with Carol's thread open
        const carolThread = chatReducer(sending, { type: "thread_opened", partnerId: CAROL, threadId: "carol-thread" });
        const refused = chatReducer(carolThread, { type: "error", message: "You are sending messages too fast" });

        expect(refused.invite?.status).toBe("failed");
        expect(refused.error).toBeNull();
        // Without an invite on its way, the open thread gets the refusal as before
        expect(chatReducer(chatReducer(carolThread, { type: "invite_cleared" }), { type: "error", message: "Blocked" }).error).toBe("Blocked");
    });

    it("is done when the invite arrives after a refusal that was meant for another message", () => {
        const refused = chatReducer(sending, { type: "error", message: "You are sending messages too fast" });
        const delivered = chatReducer(refused, { type: "message_received", message: invite, myId: ME });

        expect(delivered.invite).toBeNull();
        expect(chatReducer(creating, { type: "message_received", message: invite, myId: ME }).invite?.status).toBe("creating");
    });
});
