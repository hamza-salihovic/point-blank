import { GameEngineError } from "./errors";
import type { MatchConfig } from "./types";

/** The largest `maxShells` value the engine accepts, keeping loadouts safe to allocate and deal. */
export const MAX_SHELLS_LIMIT = 420;

/** Default match rules used for every setting the caller omits. */
export const DEFAULT_MATCH_CONFIG: MatchConfig = Object.freeze({
	startingHp: 3,
	maxRounds: 3,
	minShells: 2,
	maxShells: 8,
});

/**
 * Fills omitted settings from `DEFAULT_MATCH_CONFIG` and validates the result.
 * Returns a fresh object without mutating `overrides` or the defaults.
 *
 * @param overrides - Settings to override. Explicitly passing `undefined` is rejected.
 * @throws {GameEngineError} If any setting is invalid.
 *
 * @example
 * resolveMatchConfig({ startingHp: 5 }); // 5 HP, best of 3, 2-8 shells per loadout.
 */
export function resolveMatchConfig(overrides: Partial<MatchConfig> = {}): MatchConfig
{
	const { startingHp, maxRounds, minShells, maxShells } = { ...DEFAULT_MATCH_CONFIG, ...overrides };

	requirePositiveInteger("startingHp", startingHp);
	requirePositiveInteger("maxRounds", maxRounds);
	requirePositiveInteger("minShells", minShells);
	requirePositiveInteger("maxShells", maxShells);

	if (maxRounds % 2 === 0)
	{
		throw new GameEngineError("maxRounds must be odd.");
	}
	if (minShells > maxShells)
	{
		throw new GameEngineError("minShells must not exceed maxShells.");
	}
	if (maxShells > MAX_SHELLS_LIMIT)
	{
		throw new GameEngineError(`maxShells must not exceed ${MAX_SHELLS_LIMIT}.`);
	}

	return { startingHp, maxRounds, minShells, maxShells };
}

function requirePositiveInteger(name: keyof MatchConfig, value: number): void
{
	if (!Number.isSafeInteger(value) || value < 1)
	{
		throw new GameEngineError(`${name} must be a positive integer.`);
	}
}
