import { z } from "zod";
import { gameStateSchema, shotTargetSchema } from "./game-state.js";

export const roomIdSchema = z.string().trim().min(1).max(20);

export const lobbyRoomSchema = z.object({
  roomId: roomIdSchema,
});

export const lobbyRoomUpdatedSchema = z.object({
  roomId: roomIdSchema,
  players: z.array(z.string()),
});

export const lobbyErrorSchema = z.object({
  message: z.string(),
});

// Client events carry no user id: the server takes it from the authenticated socket (#41)
export const gameShootSchema = z.object({
  matchId: z.string().uuid(),
  target: shotTargetSchema,
});

export const matchEndReasonSchema = z.enum(["completed", "forfeit"]);

export const gameMatchEndedSchema = z.object({
  matchId: z.string().uuid(),
  winnerUserId: z.string().uuid(),
  reason: matchEndReasonSchema,
});

// Why a game action was refused, for clients to branch on; `message` is only for display
export const gameErrorCodeSchema = z.enum([
  // the engine's (#18)
  "NOT_YOUR_TURN",
  "ROUND_ENDED",
  "MATCH_ENDED",
  // the gateway's (#56)
  "ACTOR_NOT_IN_MATCH",
  "MATCH_PAUSED", // until the player who dropped reconnects (#25)
  "MATCH_ABORTED", // to the whole room: a server error stopped the match, and the room closed
]);

// A refused game action, sent to the sender only; nothing changed.
// The one exception is MATCH_ABORTED.
export const gameErrorSchema = z.object({
  code: gameErrorCodeSchema,
  message: z.string(),
});

// The seat's socket dropped mid-match: the match is paused until a socket of that user
// connects again, or the other player wins by forfeit at the deadline (#25)
export const gamePlayerDisconnectedSchema = z.object({
  matchId: z.string().uuid(),
  userId: z.string().uuid(),
  deadline: z.string().datetime(),
});

// A new socket of that user took the seat back; the match goes on
export const gamePlayerReconnectedSchema = z.object({
  matchId: z.string().uuid(),
  userId: z.string().uuid(),
});

export const chatSendSchema = z.object({
  recipientUserId: z.string().uuid(),
  content: z.string().trim().min(1).max(500),
});

export const chatMessageSchema = z.object({
  id: z.string().uuid(),
  senderUserId: z.string().uuid(),
  recipientUserId: z.string().uuid(),
  content: z.string(),
  createdAt: z.string().datetime(),
});

export const clientEvents = {
  "lobby:create_room": lobbyRoomSchema,
  "lobby:join_room": lobbyRoomSchema,
  "lobby:leave_room": lobbyRoomSchema,
  "game:shoot": gameShootSchema,
  "chat:send": chatSendSchema,
} as const;

export const serverEvents = {
  "lobby:room_created": lobbyRoomSchema,
  "lobby:room_updated": lobbyRoomUpdatedSchema,
  "lobby:room_left": lobbyRoomSchema,
  "lobby:error": lobbyErrorSchema,
  "game:state_update": gameStateSchema,
  "game:match_ended": gameMatchEndedSchema,
  "game:error": gameErrorSchema,
  "game:player_disconnected": gamePlayerDisconnectedSchema,
  "game:player_reconnected": gamePlayerReconnectedSchema,
  "chat:message": chatMessageSchema,
} as const;

export const clientEventNames = Object.keys(clientEvents);
export const serverEventNames = Object.keys(serverEvents);

export type LobbyRoomPayload = z.infer<typeof lobbyRoomSchema>;
export type LobbyRoomUpdatedPayload = z.infer<typeof lobbyRoomUpdatedSchema>;
export type LobbyErrorPayload = z.infer<typeof lobbyErrorSchema>;
export type GameShootPayload = z.infer<typeof gameShootSchema>;
export type MatchEndReason = z.infer<typeof matchEndReasonSchema>;
export type GameMatchEndedPayload = z.infer<typeof gameMatchEndedSchema>;
export type GameErrorCode = z.infer<typeof gameErrorCodeSchema>;
export type GameErrorPayload = z.infer<typeof gameErrorSchema>;
export type GamePlayerDisconnectedPayload = z.infer<typeof gamePlayerDisconnectedSchema>;
export type GamePlayerReconnectedPayload = z.infer<typeof gamePlayerReconnectedSchema>;
export type ChatSendPayload = z.infer<typeof chatSendSchema>;
export type ChatMessagePayload = z.infer<typeof chatMessageSchema>;
