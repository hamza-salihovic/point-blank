import { z } from "zod";
import { botDifficultySchema, DEFAULT_BOT_DIFFICULTY } from "./bot.js";
import {
  gameUpdateSchema,
  matchResultSchema,
  matchSnapshotSchema,
  playerIdSchema,
  shotTargetSchema,
} from "./game-state.js";
import { userPresenceSchema } from "./presence.js";

export const roomIdSchema = z
  .string()
  .trim()
  .min(1, "Room names are 1 to 20 characters long")
  .max(20, "Room names are 1 to 20 characters long")
  // Room ids become /play/<roomId>: only characters that need no escaping in a URL
  .regex(/^[A-Za-z0-9_-]*$/, "Room names can only use letters, digits, - and _");

// A turn's number, counted from 1 per match (#78)
export const turnNumberSchema = z.int().min(1);

// Milliseconds left at the moment of sending, relative so a client counts down from arrival (#78)
export const durationMsSchema = z.int().nonnegative();

export const lobbyRoomSchema = z.object({
  roomId: roomIdSchema,
});

export const lobbyRoomUpdatedSchema = z.object({
  roomId: roomIdSchema,
  players: z.array(playerIdSchema).max(2),
});

export const lobbyErrorSchema = z.object({
  message: z.string(),
});

export const lobbyPlayBotSchema = z.object({
  difficulty: botDifficultySchema.default(DEFAULT_BOT_DIFFICULTY),
});

// Client events carry no user id: the server takes it from the authenticated socket (#41)
export const gameShootSchema = z.object({
  matchId: z.uuid(),
  target: shotTargetSchema,
  // The turn the click was meant for, from the last game:updates or game:snapshot (#78): a shot
  // for a turn that is over is refused, so it can't fire into the turn after a timeout
  turn: turnNumberSchema,
});

// Ordered public updates emitted by the game engine, broadcast to both players
export const gameUpdatesSchema = z
  .object({
    matchId: z.uuid(),
    updates: z.array(gameUpdateSchema).min(1).readonly(),
    // The time the batch's last turn_start has, at the moment of sending (#78); null when the
    // batch ends the match. Relative, so a client counts it down from when it arrives.
    turnRemainingMs: durationMsSchema.nullable(),
    // The server shot for the player on turn, at themselves, because their time ran out
    timedOut: z.boolean(),
    // The number of the batch's last turn_start, to send back with game:shoot; null when the batch
    // ends the match
    turn: turnNumberSchema.nullable(),
  })
  .readonly();

// Public match state built on demand for a connecting or reconnecting client
export const gameSnapshotSchema = z
  .object({
    matchId: z.uuid(),
    // The room the match is played in: after a reload nothing else tells the client (#58)
    roomId: roomIdSchema,
    snapshot: matchSnapshotSchema,
    // The running turn's time left; null for an ended match, and while the match is paused because
    // a player is away
    turnRemainingMs: durationMsSchema.nullable(),
    // The current turn's number, to send back with game:shoot; null for an ended match
    turn: turnNumberSchema.nullable(),
  })
  .readonly();

// Why a game action was refused, for clients to branch on; `message` is only for display
export const gameErrorCodeSchema = z.enum([
  // the engine's (#18)
  "NOT_YOUR_TURN",
  "MATCH_ENDED",
  // the gateway's (#56)
  "ACTOR_NOT_IN_MATCH",
  "MATCH_PAUSED", // until the player who dropped reconnects (#25)
  "TURN_OVER", // the shot named a turn that is over (#78)
]);

// A refused game action, sent strictly to the sender only with no exceptions; nothing changed.
export const gameErrorSchema = z.object({
  code: gameErrorCodeSchema,
  message: z.string(),
});

// The seat's socket dropped mid-match: the match is paused until a socket of that user
// connects again, or the other player wins by forfeit at the deadline (#25)
export const gamePlayerDisconnectedSchema = z.object({
  matchId: z.uuid(),
  userId: z.uuid(),
  // The player's away time left, at the moment of sending: every drop draws from one budget per
  // match (#78). Relative, so a client counts it down from when it arrives, whatever its clock says.
  remainingMs: durationMsSchema,
});

// A new socket of that user took the seat back; the match goes on
export const gamePlayerReconnectedSchema = z.object({
  matchId: z.uuid(),
  userId: z.uuid(),
  // The clock resumed with the time it had left; null while another player is still away
  turnRemainingMs: durationMsSchema.nullable(),
});

// Longest chat message, counted after trimming
export const CHAT_MESSAGE_MAX_LENGTH = 420;

export const chatSendSchema = z.object({
  recipientUserId: z.uuid(),
  content: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
});

// A conversation keeps its newest messages only; each send deletes the ones past this
export const CHAT_CONVERSATION_CAP = 200;

// A typing pulse expires locally even if the sender disconnects without sending a DM.
export const CHAT_TYPING_TTL_MS = 3_000;
export const chatTypingSchema = z.object({ recipientUserId: z.uuid() });
export const chatTypingNoticeSchema = z.object({ senderUserId: z.uuid() });

// The reader acknowledges only the messages actually displayed in the open thread.
export const chatReadSchema = z.object({
  senderUserId: z.uuid(),
  messageIds: z.array(z.uuid()).min(1).max(CHAT_CONVERSATION_CAP),
});
export const chatReceiptSchema = chatReadSchema.extend({
  recipientUserId: z.uuid(),
  readAt: z.iso.datetime(),
});

// Only the server attaches this metadata. The two user IDs on the message identify
// the thread's participants in roster order, not an author.
export const chatSystemSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("match_start"), matchId: z.uuid() }),
  z.object({ type: z.literal("match_end"), matchId: z.uuid(), result: matchResultSchema }),
]);

export const chatMessageSchema = z.object({
  id: z.uuid(),
  senderUserId: z.uuid(),
  recipientUserId: z.uuid(),
  content: z.string(),
  createdAt: z.iso.datetime(),
  system: chatSystemSchema.optional(),
  readAt: z.iso.datetime().optional(),
});

// Why a chat message was refused, for clients to branch on; `message` is only for display
export const chatErrorCodeSchema = z.enum([
  "SELF_MESSAGE",
  "RECIPIENT_NOT_FOUND",
  "BLOCKED", // either user blocked the other
  "RATE_LIMITED", // more than CHAT_RATE_LIMIT.messages sends in CHAT_RATE_LIMIT.windowMs
]);

// A refused chat:send, sent to the sender only; nothing was stored or delivered
export const chatErrorSchema = z.object({
  code: chatErrorCodeSchema,
  message: z.string(),
});

export const clientEvents = {
  "lobby:create_room": lobbyRoomSchema,
  "lobby:join_room": lobbyRoomSchema,
  "lobby:leave_room": lobbyRoomSchema,
  "lobby:play_bot": lobbyPlayBotSchema,
  "game:shoot": gameShootSchema,
  "chat:send": chatSendSchema,
  "chat:typing": chatTypingSchema,
  "chat:read": chatReadSchema,
} as const;

export const serverEvents = {
  "lobby:room_created": lobbyRoomSchema,
  "lobby:room_updated": lobbyRoomUpdatedSchema,
  "lobby:room_left": lobbyRoomSchema,
  "lobby:error": lobbyErrorSchema,
  "game:updates": gameUpdatesSchema,
  "game:snapshot": gameSnapshotSchema,
  "game:error": gameErrorSchema,
  "game:player_disconnected": gamePlayerDisconnectedSchema,
  "game:player_reconnected": gamePlayerReconnectedSchema,
  "chat:message": chatMessageSchema,
  "chat:typing": chatTypingNoticeSchema,
  "chat:read": chatReceiptSchema,
  "chat:error": chatErrorSchema,
  "presence:update": userPresenceSchema,
} as const;

export const clientEventNames = Object.keys(clientEvents);
export const serverEventNames = Object.keys(serverEvents);

export type LobbyRoomPayload = z.infer<typeof lobbyRoomSchema>;
export type LobbyRoomUpdatedPayload = z.infer<typeof lobbyRoomUpdatedSchema>;
export type LobbyErrorPayload = z.infer<typeof lobbyErrorSchema>;
export type LobbyPlayBotInput = z.input<typeof lobbyPlayBotSchema>;
export type LobbyPlayBotPayload = z.infer<typeof lobbyPlayBotSchema>;
export type GameShootPayload = z.infer<typeof gameShootSchema>;
export type GameUpdatesPayload = z.infer<typeof gameUpdatesSchema>;
export type GameSnapshotPayload = z.infer<typeof gameSnapshotSchema>;
export type GameErrorCode = z.infer<typeof gameErrorCodeSchema>;
export type GameErrorPayload = z.infer<typeof gameErrorSchema>;
export type GamePlayerDisconnectedPayload = z.infer<typeof gamePlayerDisconnectedSchema>;
export type GamePlayerReconnectedPayload = z.infer<typeof gamePlayerReconnectedSchema>;
export type ChatSendPayload = z.infer<typeof chatSendSchema>;
export type ChatMessagePayload = z.infer<typeof chatMessageSchema>;
export type ChatErrorCode = z.infer<typeof chatErrorCodeSchema>;
export type ChatErrorPayload = z.infer<typeof chatErrorSchema>;
export type ChatTypingPayload = z.infer<typeof chatTypingSchema>;
export type ChatTypingNoticePayload = z.infer<typeof chatTypingNoticeSchema>;
export type ChatReadPayload = z.infer<typeof chatReadSchema>;
export type ChatReceiptPayload = z.infer<typeof chatReceiptSchema>;
export type ChatSystemPayload = z.infer<typeof chatSystemSchema>;
