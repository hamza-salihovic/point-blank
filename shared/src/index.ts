export { apiKeyStatusSchema, issueApiKeyQuerySchema, issuedApiKeySchema } from "./api-keys.js";
export type { ApiKeyStatus, IssueApiKeyQuery, IssuedApiKey } from "./api-keys.js";

export {
  authUserSchema,
  emailSchema,
  loginSchema,
  passwordSchema,
  registerSchema,
  usernameSchema,
} from "./auth.js";
export type { AuthUser, FortyTwoStatus, LoginPayload, RegisterPayload } from "./auth.js";

export {
  BOT_DIFFICULTIES,
  BOT_DISPLAY_NAMES,
  BOT_ID_PREFIX,
  DEFAULT_BOT_DIFFICULTY,
  botDifficultySchema,
  botIdSchema,
  getBotDifficulty,
  getBotDisplayName,
  isBotPlayer,
  makeBotId,
} from "./bot.js";
export type { BotDifficulty, BotId } from "./bot.js";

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
  playerIdSchema,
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
  CHAT_CONVERSATION_CAP,
  CHAT_MESSAGE_MAX_LENGTH,
  CHAT_TYPING_TTL_MS,
  chatErrorCodeSchema,
  chatErrorSchema,
  chatMessageSchema,
  chatReadSchema,
  chatReceiptSchema,
  chatSendSchema,
  chatSystemSchema,
  chatTypingNoticeSchema,
  chatTypingSchema,
  clientEventNames,
  clientEvents,
  durationMsSchema,
  gameErrorCodeSchema,
  gameErrorSchema,
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameShootSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  lobbyErrorSchema,
  lobbyPlayBotSchema,
  lobbyRoomSchema,
  lobbyRoomUpdatedSchema,
  roomIdSchema,
  serverEventNames,
  serverEvents,
  turnNumberSchema,
} from "./socket-events.js";
export type {
  ChatErrorCode,
  ChatErrorPayload,
  ChatMessagePayload,
  ChatReadPayload,
  ChatReceiptPayload,
  ChatSendPayload,
  ChatSystemPayload,
  ChatTypingNoticePayload,
  ChatTypingPayload,
  GameErrorCode,
  GameErrorPayload,
  GamePlayerDisconnectedPayload,
  GamePlayerReconnectedPayload,
  GameShootPayload,
  GameSnapshotPayload,
  GameUpdatesPayload,
  LobbyErrorPayload,
  LobbyPlayBotInput,
  LobbyPlayBotPayload,
  LobbyRoomPayload,
  LobbyRoomUpdatedPayload,
} from "./socket-events.js";

export {
	MATCH_HISTORY_SIZE,
	AVATAR_MAX_BYTES,
	AVATAR_MAX_PIXELS,
	AVATAR_MIME_TYPES,
	userIdSchema,
	avatarUrlSchema,
	minimalUserSchema,
	publicUserSchema,
	avatarUserSchema,
	updateProfileSchema,
	achievementRequirementOperatorSchema,
	matchEntrySchema,

	userStatsSchema,
	userExtendedStatsSchema,
	achievementRequirementSchema,
	achievementSchema
} from "./users.js"
export type {
	UserId,
	AvatarUrl,
	MinimalUser,
	PublicUser,
	AvatarUser,
	UpdateProfilePayload,
	UrlQuery,
	AchievementRequirementOperator,
	MatchEntry,

	UserStats,
	UserExtendedStats,
	AchievementRequirement,
	Achievement
} from "./users.js"

export {
	friendDataSchema
} from "./friends.js"
export type {
	FriendData
} from "./friends.js"

export {
	actionTypeSchema,
	recorderMatchStatusSchema,
	actionSchema,
	roundRecordSchema,
	matchPlayerSchema,
	minimalMatchRecordSchema,
	matchRecordSchema
} from "./recorder.js"
export type {
	ActionType,
	RecorderMatchStatus,
	Action,
	RoundRecord,
	MatchPlayer,
	MinimalMatchRecord,
	MatchRecord
} from "./recorder.js"

export {
  chatConversationSchema,
  chatHistoryQuerySchema,
  CHAT_HISTORY_PAGE_SIZE,
  CHAT_RATE_LIMIT,
  CHAT_RETENTION_DAYS,
  formatGameInvite,
  GAME_INVITE_PREFIX,
  parseGameInvite,
} from "./chat.js";
export type { ChatConversation, ChatHistoryQuery } from "./chat.js";

export {
  PRESENCE_STATUSES,
  presenceSnapshotSchema,
  presenceStatusSchema,
  userPresenceSchema,
} from "./presence.js";
export type {
  PresenceSnapshot,
  PresenceStatus,
  UserPresence,
} from "./presence.js";

export {
	LEADERBOARD_SIZE,
	leaderboardEntrySchema,
	leaderboardSchema
} from "./leaderboard.js"
export type {
	LeaderboardEntry
} from "./leaderboard.js"
