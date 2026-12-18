import { resolveMatchConfig } from "./config";
import { RandomDealer, type Dealer } from "./dealer";
import { GameEngineError } from "./errors";
import {
	checkShot,
	finishMatch,
	forfeitMatch,
	matchSnapshot,
	resolveShot,
	startMatch,
	type EngineState,
	type MatchState,
} from "./rules";
import type {
	ActionResult,
	GameUpdate,
	MatchConfig,
	MatchEnd,
	MatchSnapshot,
	PlayerId,
	Roster,
	ShotTarget,
	TerminationReason,
} from "./types";

/**
 * One match of Point Blank. Create one engine per match with `GameEngine.start`.
 *
 * Owns the authoritative state (including the hidden firing order and seed) and
 * returns only what players may know. Send each returned batch in order before
 * making the next call.
 */
export class GameEngine
{
	/** Server-only seed from the match's dealer, retained after match end. Never send to clients. */
	readonly seed: number | null;
	readonly #dealer: Dealer;
	/** Running match state, or its public end state once finished. */
	#state: EngineState;

	private constructor(state: MatchState, dealer: Dealer)
	{
		this.#state = state;
		this.#dealer = dealer;
		this.seed = dealer.seed ?? null;
	}

	/**
	 * Starts a match between two players.
	 *
	 * @param roster - Two distinct, valid player IDs. The caller validates each ID;
	 *   the engine only rejects duplicates.
	 * @param config - Settings to override; omitted fields use `DEFAULT_MATCH_CONFIG`.
	 * @param dealer - Source of randomness. Defaults to `new RandomDealer()` (auto-generates a seed);
	 *   pass `new RandomDealer({ seed })` to replay or a scripted dealer in tests.
	 * @returns The new engine instance and the ordered opening updates.
	 * @throws {GameEngineError} If the roster repeats a player, the config is invalid, or the
	 *   dealer deals an invalid loadout.
	 */
	static start(
		roster: Roster,
		config: Partial<MatchConfig> = {},
		dealer: Dealer = new RandomDealer(),
	): { engine: GameEngine; updates: readonly GameUpdate[] }
	{
		const [first, second] = roster;
		if (first === second)
		{
			throw new GameEngineError("A match needs two distinct players.");
		}

		const { state, updates } = startMatch([first, second], resolveMatchConfig(config), dealer);
		return { engine: new GameEngine(state, dealer), updates };
	}

	/**
	 * Returns a detached public copy of the match state for connecting or reconnecting clients.
	 */
	snapshot(): MatchSnapshot
	{
		return matchSnapshot(this.#state);
	}

	/**
	 * Fires the next shell for a player.
	 *
	 * @param shooterId - Must come from the authenticated connection, never from the request body.
	 * @param target - Relative to the shooter: `"self"` or `"opponent"`.
	 * @returns Ordered public updates on success, or a rejection code to report only to the shooter.
	 *   A rejected shot or throwing dealer leaves match state unchanged.
	 * @throws {GameEngineError} If the dealer returns an invalid loadout on reload or next round.
	 */
	shoot(shooterId: PlayerId, target: ShotTarget): ActionResult
	{
		if (this.#state.status === "ended")
		{
			return { ok: false, error: "match_over" };
		}

		const error = checkShot(this.#state, shooterId);
		if (error !== null)
		{
			return { ok: false, error };
		}

		const { state, updates } = resolveShot(this.#state, shooterId, target, this.#dealer);
		this.#state = state;
		return { ok: true, updates };
	}

	/**
	 * Ends the match by forfeit, awarding the win to the opponent while preserving
	 * the current round score.
	 *
	 * @param forfeitingPlayerId - The roster player who forfeited.
	 * @returns The final `match_end` update.
	 * @throws {GameEngineError} If the match has already ended or the player is not in the roster.
	 */
	forfeit(forfeitingPlayerId: PlayerId): readonly [MatchEnd]
	{
		if (this.#state.status === "ended")
		{
			throw new GameEngineError("The match has already ended.");
		}

		const { state, updates } = forfeitMatch(this.#state, forfeitingPlayerId);
		this.#state = state;
		return updates;
	}

	/**
	 * Ends the match without a winner after an unrecoverable backend fault.
	 *
	 * @param reason - Why the match was terminated.
	 * @returns The final `match_end` update.
	 * @throws {GameEngineError} If the match has already ended.
	 */
	terminate(reason: TerminationReason): readonly [MatchEnd]
	{
		if (this.#state.status === "ended")
		{
			throw new GameEngineError("The match has already ended.");
		}

		const { state, updates } = finishMatch(this.#state, { kind: "terminated", reason });
		this.#state = state;
		return updates;
	}
}
