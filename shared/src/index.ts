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
  gameShootSchema,
  lobbyErrorSchema,
  lobbyRoomSchema,
  lobbyRoomUpdatedSchema,
  roomIdSchema,
  serverEventNames,
  serverEvents,
} from "./socket-events.js";
export type {
  ChatMessagePayload,
  ChatSendPayload,
  GameShootPayload,
  LobbyErrorPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
} from "./socket-events.js";
