export {
  authUserSchema,
  emailSchema,
  loginSchema,
  passwordSchema,
  registerSchema,
  usernameSchema,
} from "./auth.js";
export type { AuthUser, LoginPayload, RegisterPayload } from "./auth.js";

export {
  gameStateSchema,
  lastActionSchema,
  playerSchema,
  shellSchema,
  shotTargetSchema,
} from "./game-state.js";
export type {
  GameState,
  LastAction,
  PlayerState,
  Shell,
  ShotTarget,
} from "./game-state.js";

export {
  chatMessageSchema,
  chatSendSchema,
  clientEventNames,
  clientEvents,
  gameErrorCodeSchema,
  gameErrorSchema,
  gameMatchEndedSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameShootSchema,
  lobbyErrorSchema,
  lobbyRoomSchema,
  lobbyRoomUpdatedSchema,
  matchEndReasonSchema,
  roomIdSchema,
  serverEventNames,
  serverEvents,
} from "./socket-events.js";
export type {
  ChatMessagePayload,
  ChatSendPayload,
  GameErrorCode,
  GameErrorPayload,
  GameMatchEndedPayload,
  GamePlayerDisconnectedPayload,
  GamePlayerReconnectedPayload,
  GameShootPayload,
  LobbyErrorPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
  MatchEndReason,
} from "./socket-events.js";

export {
	userIdSchema,
	avatarUrlSchema,
	minimalUserSchema,
	publicUserSchema
} from "./users.js"
export type {
	UserId,
	AvatarUrl,
	MinimalUser,
	PublicUser
} from "./users.js"