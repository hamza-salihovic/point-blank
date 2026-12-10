import { z } from "zod";
import { botIdSchema } from "./bot.js";
import { userIdSchema } from "./users.js";

/** Shot target relative to the shooter. */
export const shotTargetSchema = z.enum(["self", "opponent"]);

/** A shell type in the shotgun chamber. */
export const shellSchema = z.enum(["live", "blank"]);

/** Relative target chosen by a player when firing. */
export type ShotTarget = z.infer<typeof shotTargetSchema>;

/** Shell type loaded into the shotgun. */
export type Shell = z.infer<typeof shellSchema>;

/**
 * A player's stable in-match identity: either a human user UUID or a canonical
 * AI opponent ID (`"bot:<difficulty>"`).
 */
export const playerIdSchema = z.union([userIdSchema, botIdSchema]);

/**
 * A player's stable in-match identity, supplied by the authenticated backend:
 * either a human user UUID or a canonical AI opponent ID (`"bot:<difficulty>"`).
 */
export type PlayerId = z.infer<typeof playerIdSchema>;

/** The two players of a match. The roster stays the same for the whole match. */
export const rosterSchema = z
  .tuple([playerIdSchema, playerIdSchema])
  .readonly();

/** One non-negative integer per player, keyed by player ID. */
export const perPlayerIntSchema = z
  .record(playerIdSchema, z.int().nonnegative())
  .readonly();

const shellCountShape = {
  live: z.int().nonnegative(),
  blank: z.int().nonnegative(),
} satisfies Record<Shell, z.ZodType>;

/** Odd positive integer round count for best-of-N matches (e.g. 3 = first to 2). */
export const maxRoundsSchema = z.int()
  .min(1)
  .refine((n) => n % 2 === 1, "maxRounds must be odd");

/** Count of each shell type in a loadout (initial on announcement, remaining on snapshot). */
export const shellCountsSchema = z.object(shellCountShape).readonly();

/** Why a match was terminated without a winner. */
export const terminationReasonSchema = z.enum(["server_error"]);

/** Result when a player wins a majority of rounds. */
export const completedMatchResultSchema = z.object({
  kind: z.literal("completed"),
  winnerId: playerIdSchema,
  roundWins: perPlayerIntSchema,
});

/** Result when a player forfeits and the opponent wins with the current round score. */
export const forfeitMatchResultSchema = z.object({
  kind: z.literal("forfeit"),
  winnerId: playerIdSchema,
  roundWins: perPlayerIntSchema,
});

/** Result when the backend stops a match without a winner. */
export const terminatedMatchResultSchema = z.object({
  kind: z.literal("terminated"),
  reason: terminationReasonSchema,
});

/**
 * How a match ended: played to a winner, forfeited by a player, or stopped by
 * the backend without a winner. Completed and forfeit results include the
 * current round score, so the backend can record it without tracking every
 * update.
 */
export const matchResultSchema = z
  .discriminatedUnion("kind", [
    completedMatchResultSchema,
    forfeitMatchResultSchema,
    terminatedMatchResultSchema,
  ])
  .readonly();

/** The first update of every match. HP follows in the next `round_start`. */
export const matchStartSchema = z.object({
  type: z.literal("match_start"),
  players: rosterSchema,
  maxRounds: maxRoundsSchema,
});

/** A new round begins, and every player's HP is reset. */
export const roundStartSchema = z.object({
  type: z.literal("round_start"),
  round: z.int().min(1),
  hp: perPlayerIntSchema,
});

/** A new loadout was dealt. Only its composition is announced; the firing order stays hidden. */
export const loadoutAnnouncementSchema = z.object({
  type: z.literal("loadout_announcement"),
  shellCounts: shellCountsSchema,
});

/**
 * The named player may now shoot. Sent at round start and after every
 * non-lethal shot (including when a player keeps the turn after a
 * self-targeted blank), acting as a call to action.
 */
export const turnStartSchema = z.object({
  type: z.literal("turn_start"),
  playerId: playerIdSchema,
});

/** A shell was fired and revealed. */
export const shotOutcomeSchema = z.object({
  type: z.literal("shot_outcome"),
  shooterId: playerIdSchema,
  targetId: playerIdSchema,
  shell: shellSchema,
  targetHp: z.int().nonnegative(),
});

/** A round ended, and its winner gains one round win. */
export const roundEndSchema = z.object({
  type: z.literal("round_end"),
  winnerId: playerIdSchema,
});

/** The last update of every match. */
export const matchEndSchema = z.object({
  type: z.literal("match_end"),
  result: matchResultSchema,
});

/**
 * Any update the engine sends to players, identified by its `type`.
 * Every update is public: deliver each one to both players, in the order the engine returns them.
 */
export const gameUpdateSchema = z
  .discriminatedUnion("type", [
    matchStartSchema,
    roundStartSchema,
    loadoutAnnouncementSchema,
    turnStartSchema,
    shotOutcomeSchema,
    roundEndSchema,
    matchEndSchema,
  ])
  .readonly();

/** The public state of a match in progress. */
export const runningMatchSnapshotSchema = z.object({
  status: z.literal("running"),
  players: rosterSchema,
  maxRounds: maxRoundsSchema,
  startingHp: z.int().min(1),
  round: z.int().min(1),
  roundWins: perPlayerIntSchema,
  hp: perPlayerIntSchema,
  turnId: playerIdSchema,
  shellCounts: shellCountsSchema,
});

/** The public state of a match that has ended. */
export const endedMatchSnapshotSchema = z.object({
  status: z.literal("ended"),
  players: rosterSchema,
  maxRounds: maxRoundsSchema,
  result: matchResultSchema,
});

/** The public state of a match, built on demand for a connecting or reconnecting client. */
export const matchSnapshotSchema = z
  .discriminatedUnion("status", [
    runningMatchSnapshotSchema,
    endedMatchSnapshotSchema,
  ])
  .readonly();

/** The two players of a match. The roster stays the same for the whole match. */
export type Roster = z.infer<typeof rosterSchema>;

/** One value per player, keyed by player ID. */
export type PerPlayer<T> = Readonly<Record<PlayerId, T>>;

/** Count of each shell type in a loadout, including types with a count of 0. */
export type ShellCounts = z.infer<typeof shellCountsSchema>;

/** Why a match was terminated without a winner. */
export type TerminationReason = z.infer<typeof terminationReasonSchema>;

/** How a match ended: completed, forfeit, or terminated without a winner. */
export type MatchResult = z.infer<typeof matchResultSchema>;

/** Any public update emitted by the game engine. */
export type GameUpdate = z.infer<typeof gameUpdateSchema>;

/** The first update of every match. */
export type MatchStart = Extract<GameUpdate, { type: "match_start" }>;

/** A new round begins, and every player's HP is reset. */
export type RoundStart = Extract<GameUpdate, { type: "round_start" }>;

/** A new loadout composition announcement. */
export type LoadoutAnnouncement = Extract<
  GameUpdate,
  { type: "loadout_announcement" }
>;

/** Turn handoff or continuation update indicating which player may shoot. */
export type TurnStart = Extract<GameUpdate, { type: "turn_start" }>;

/** Outcome of a fired shell. */
export type ShotOutcome = Extract<GameUpdate, { type: "shot_outcome" }>;

/** A round ended, awarding one round win to the winner. */
export type RoundEnd = Extract<GameUpdate, { type: "round_end" }>;

/** The final update of a match. */
export type MatchEnd = Extract<GameUpdate, { type: "match_end" }>;

/** Public match snapshot for a connecting or reconnecting client. */
export type MatchSnapshot = z.infer<typeof matchSnapshotSchema>;

/** Public state of a running match. */
export type RunningMatchSnapshot = Extract<
  MatchSnapshot,
  { status: "running" }
>;

/** Public state of an ended match. */
export type EndedMatchSnapshot = Extract<MatchSnapshot, { status: "ended" }>;
