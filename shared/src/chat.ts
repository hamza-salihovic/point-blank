import { z } from "zod";
import { chatMessageSchema, roomIdSchema } from "./socket-events.js";
import { publicUserSchema } from "./users.js";

// REST side of the chat (#33); live messages go over the socket (socket-events.ts)

// GET /api/chat/:userId returns at most this many messages, newest first
export const CHAT_HISTORY_PAGE_SIZE = 50;

// chat:send per user, across all their tabs: at most `messages` in any `windowMs`.
// One more is refused with chat:error RATE_LIMITED. That refusal is free; every other refusal
// (SELF_MESSAGE, RECIPIENT_NOT_FOUND, BLOCKED) counts like a send.
export const CHAT_RATE_LIMIT = { messages: 5, windowMs: 5_000 } as const;

// A conversation keeps its newest messages only; each send deletes the ones past this
export const CHAT_CONVERSATION_CAP = 200;

// Messages older than this are deleted
export const CHAT_RETENTION_DAYS = 30;

// GET /api/chat/:userId?before=<messageId>: the page of messages older than `before`.
// A `before` that no longer exists (deleted by age or by the cap) gives an empty page:
// both delete the oldest messages first, so nothing older is left either.
export const chatHistoryQuerySchema = z.object({
  before: z.uuid().optional(),
});

// GET /api/chat: one entry per user I have exchanged messages with, newest first,
// friends or not. The partner has the same shape as in GET /api/friends.
export const chatConversationSchema = z.object({
  partner: publicUserSchema,
  lastMessage: chatMessageSchema,
});

// A game invite is a normal chat message: this prefix, then the room id (#35)
export const GAME_INVITE_PREFIX = "/invite ";

export function formatGameInvite(roomId: string): string {
  return GAME_INVITE_PREFIX + roomId;
}

// The room id of an invite message, or null for any other message
export function parseGameInvite(content: string): string | null {
  if (!content.startsWith(GAME_INVITE_PREFIX)) return null;
  const result = roomIdSchema.safeParse(content.slice(GAME_INVITE_PREFIX.length));
  return result.success ? result.data : null;
}

export type ChatHistoryQuery = z.infer<typeof chatHistoryQuerySchema>;
export type ChatConversation = z.infer<typeof chatConversationSchema>;
