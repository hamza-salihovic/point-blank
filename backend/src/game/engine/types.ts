import type { GameUpdate } from "@pointblank/shared";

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
	ShellCounts,
	ShotOutcome,
	ShotTarget,
	TerminationReason,
	TurnStart,
} from "@pointblank/shared";

/** Tunable rules shared across every round of a match. */
export type MatchConfig = {
	/** HP each player starts with at the beginning of every round. */
	readonly startingHp: number;
	/**
	 * Maximum rounds a match can last. Must be odd so one player always wins
	 * a majority (`(maxRounds + 1) / 2`): with 3, first to 2 wins.
	 */
	readonly maxRounds: number;
	/** Inclusive lower bound on shells per loadout. */
	readonly minShells: number;
	/** Inclusive upper bound on shells per loadout (at most `MAX_SHELLS_LIMIT`). */
	readonly maxShells: number;
};

/**
 * Why an action was rejected. Shots are checked in the order listed, and the
 * first failed check is reported.
 */
export type ActionError = "match_over" | "not_in_match" | "not_your_turn";

/**
 * Outcome of a player's action.
 * If accepted, send `updates` to both players in order.
 * If rejected, nothing changed; report `error` only to the acting player.
 */
export type ActionResult =
	| { readonly ok: true; readonly updates: readonly GameUpdate[] }
	| { readonly ok: false; readonly error: ActionError };
