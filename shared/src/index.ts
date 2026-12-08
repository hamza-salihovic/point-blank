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
  completedMatchResultSchema,
  endedMatchSnapshotSchema,
  forfeitMatchResultSchema,
  gameUpdateSchema,
  loadoutAnnouncementSchema,
  matchEndSchema,
  matchResultSchema,
  matchSnapshotSchema,
  matchStartSchema,
  maxRoundsSchema,
  perPlayerIntSchema,
  rosterSchema,
  roundEndSchema,
  roundStartSchema,
  runningMatchSnapshotSchema,
  shellCountsSchema,
  shellSchema,
  shotOutcomeSchema,
  shotTargetSchema,
  terminatedMatchResultSchema,
  terminationReasonSchema,
  turnStartSchema,
} from "./game-state.js";
export type {
  EndedMatchSnapshot,
  GameUpdate,
  LoadoutAnnouncement,
  MatchEnd,
  MatchResult,
  MatchSnapshot,
  MatchStart,
  PerPlayer,
  PlayerId,
  Roster,
  RoundEnd,
  RoundStart,
  RunningMatchSnapshot,
  Shell,
  ShellCounts,
  ShotOutcome,
  ShotTarget,
  TerminationReason,
  TurnStart,
} from "./game-state.js";

export {
  chatMessageSchema,
  chatSendSchema,
  clientEventNames,
  clientEvents,
  gameErrorCodeSchema,
  gameErrorSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameShootSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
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
  GameErrorCode,
  GameErrorPayload,
  GamePlayerDisconnectedPayload,
  GamePlayerReconnectedPayload,
  GameShootPayload,
  GameSnapshotPayload,
  GameUpdatesPayload,
  LobbyErrorPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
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
	PublicUser,
	UrlQuery
} from "./users.js"

export {
	friendDataSchema
} from "./friends.js"
export type {
	FriendData
} from "./friends.js"