import { z } from "zod";
import { botDifficultySchema, DEFAULT_BOT_DIFFICULTY } from "./bot.js";
import {
  gameUpdateSchema,
  matchSnapshotSchema,
  playerIdSchema,
  shotTargetSchema,
} from "./game-state.js";

export const roomIdSchema = z.string().trim().min(1).max(20);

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
});

// Ordered public updates emitted by the game engine, broadcast to both players
export const gameUpdatesSchema = z
  .object({
    matchId: z.uuid(),
    updates: z.array(gameUpdateSchema).min(1).readonly(),
  })
  .readonly();

// Public match state built on demand for a connecting or reconnecting client
export const gameSnapshotSchema = z
  .object({
    matchId: z.uuid(),
    snapshot: matchSnapshotSchema,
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
  deadline: z.iso.datetime(),
});

// A new socket of that user took the seat back; the match goes on
export const gamePlayerReconnectedSchema = z.object({
  matchId: z.uuid(),
  userId: z.uuid(),
});

// Longest chat message, counted after trimming
export const CHAT_MESSAGE_MAX_LENGTH = 420;

export const chatSendSchema = z.object({
  recipientUserId: z.uuid(),
  content: z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH),
});

export const chatMessageSchema = z.object({
  id: z.uuid(),
  senderUserId: z.uuid(),
  recipientUserId: z.uuid(),
  content: z.string(),
  createdAt: z.iso.datetime(),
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
  "chat:error": chatErrorSchema,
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
