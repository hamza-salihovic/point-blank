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
export type ChatSendPayload = z.infer<typeof chatSendSchema>;
export type ChatMessagePayload = z.infer<typeof chatMessageSchema>;
