import type { GameUpdate, MatchResult, Roster } from "@pointblank/shared";

/**
 * Who plays a match, where, and since when. It is the same on every event of one match.
 *
 * Whether a seat is a bot, and at which difficulty, follows from `players` (`isBotPlayer`,
 * `getBotDifficulty` in `@pointblank/shared`), so it is not repeated here.
 */
export type MatchInfo = Readonly<{
  matchId: string;
  // The lobby room the match is played in
  roomId: string;
  players: Roster;
  startedAt: Date;
}>;

/** A match started: its opening batch follows as the next `matchUpdates` of this match. */
export type MatchStartedEvent = Readonly<{
  match: MatchInfo;
  /** Server-only dealer seed (`null` for unseeded scripted test dealers). Never send to clients. */
  seed: number | null;
}>;

/** One batch of the match, the same updates its room is sent as `game:updates`. */
export type MatchUpdatesEvent = Readonly<{
  match: MatchInfo;
  /** Ordered public engine updates committed by the engine. */
  updates: readonly GameUpdate[];
  /** Turn number for the batch's last `turn_start`, or `null` when the batch ends the match. */
  turn: number | null;
  /** True when the server fired a self-shot because the turn clock ran out. */
  timedOut: boolean;
  /** Wall-clock timestamp when this batch was committed. */
  at: Date;
}>;

/** The match is over and its room closed. Always the last event of a match. */
export type MatchEndedEvent = Readonly<{
  match: MatchInfo;
  result: MatchResult;
  endedAt: Date;
  /** Monotonic match duration in milliseconds. */
  durationMs: number;
}>;

export type GameEventMap = {
  readonly matchStarted: MatchStartedEvent;
  readonly matchUpdates: MatchUpdatesEvent;
  readonly matchEnded: MatchEndedEvent;
};

export type GameEventName = keyof GameEventMap;
export type GameEventHandler<T> = (event: T) => void | Promise<void>;

/**
 * Handlers for the events a consumer cares about. Each runs synchronously with the listener as
 * `this`, so a class can pass itself to `subscribe`. Returned promises are not awaited, only their
 * rejections are logged: consumers whose async work must stay in order (such as database writes)
 * must chain it per match. A handler that throws or rejects never reaches the game or the other
 * listeners.
 */
export type GameEventListener = {
  readonly [K in GameEventName]?: GameEventHandler<GameEventMap[K]>;
};

/**
 * Read-only subscription contract for backend consumers.
 *
 * Every match that starts sends `matchStarted`, then its batches as `matchUpdates`, then exactly
 * one `matchEnded`, in that order and nothing after. A match that fails to start sends nothing.
 * Shutting the app down ends no match: running matches send no `matchEnded`.
 */
export interface GameEvents {
  /** Returns the function that unsubscribes this listener. Calling it again does nothing. */
  subscribe(listener: GameEventListener): () => void;
}

/** Nest token for {@link GameEvents}: what services outside the game inject to listen. */
export const GAME_EVENTS = Symbol("GAME_EVENTS");
