import type { Shell } from "@pointblank/shared";
import { MAX_SHELLS_LIMIT } from "./config";
import {
	createMulberry32,
	MAX_SEED,
	MIN_SEED,
	randomSeed,
	rollUniformUint32,
	UINT32_RANGE,
} from "./prng";

/**
 * The engine's only source of randomness.
 * Pass a seeded `RandomDealer` for replays or a scripted dealer in tests.
 */
export interface Dealer
{
	/** Optional 32-bit integer seed used by deterministic dealers. Server-only; never send to clients. */
	readonly seed?: number;

	/**
	 * Deals `minShells` to `maxShells` shells (inclusive) and returns their
	 * hidden firing order, first shell first.
	 */
	dealLoadout(minShells: number, maxShells: number): readonly Shell[];

	/** Returns a uniform integer from `0` to `outcomes - 1`. */
	roll(outcomes: number): number;
}

/**
 * How a `RandomDealer` picks a loadout's composition. A single-shell loadout is always unbiased; otherwise:
 *
 * - `"guaranteed"`: both live and blank shells appear. If every shell comes out the same type, one random
 *   position is flipped to the opposite type.
 * - `"softened"`: like `"guaranteed"`, but keeps an all-one-type draw one time in eight, so such loadouts
 *   stay possible while being eight times rarer than with `"unbiased"`.
 * - `"unbiased"`: each shell's type is an independent 50/50 pick, so a loadout may hold only one type.
 *
 * In every mode, every firing order of a composition is equally likely.
 */
export type LoadoutMode = "guaranteed" | "softened" | "unbiased";

/** Options for constructing a `RandomDealer`. */
export type RandomDealerOptions = {
	/** Loadout composition mode. Defaults to `"guaranteed"`. */
	readonly mode?: LoadoutMode;
	/** Signed 32-bit integer seed. Defaults to a fresh `randomSeed()`. */
	readonly seed?: number;
};

/** In `"softened"` mode, an all-one-type draw is kept one time in this many. */
const SOFTENED_KEEP_ODDS = 8;

const OPPOSITE_SHELL: Readonly<Record<Shell, Shell>> = {
	live: "blank",
	blank: "live",
};

/**
 * Deterministic seeded dealer backed by `prng.ts` (Mulberry32).
 * Same `seed` and `mode` always produce the exact same sequence of rolls and loadouts.
 */
export class RandomDealer implements Dealer
{
	readonly mode: LoadoutMode;
	readonly seed: number;
	readonly #nextUint32: () => number;

	/**
	 * @param options - Optional loadout mode and 32-bit integer seed.
	 * @throws {RangeError} If `seed` is not a signed 32-bit integer (`MIN_SEED` to `MAX_SEED`).
	 */
	constructor(options: RandomDealerOptions = {})
	{
		const mode = options.mode ?? "guaranteed";
		const seed = options.seed ?? randomSeed();
		if (!Number.isInteger(seed) || seed < MIN_SEED || seed > MAX_SEED)
		{
			throw new RangeError(`Seed must be a signed 32-bit integer (${MIN_SEED} to ${MAX_SEED}).`);
		}
		this.mode = mode;
		this.seed = seed | 0;
		this.#nextUint32 = createMulberry32(this.seed);
	}

	/**
	 * Picks the loadout size uniformly between `minShells` and `maxShells` (inclusive), then
	 * composes the loadout according to `mode`.
	 * Keeping a draw depends only on its composition, so an untouched draw keeps its
	 * independently picked order; flipping one uniformly random shell on an all-same draw
	 * places the opposite shell uniformly, so every firing order stays equally likely.
	 *
	 * @throws {RangeError} If limits are not integers with `1 <= minShells <= maxShells <= MAX_SHELLS_LIMIT`.
	 */
	dealLoadout(minShells: number, maxShells: number): Shell[]
	{
		if (!Number.isSafeInteger(minShells) || !Number.isSafeInteger(maxShells)
			|| minShells < 1 || minShells > maxShells || maxShells > MAX_SHELLS_LIMIT)
		{
			throw new RangeError(
				`Shell limits must be integers with 1 <= minShells <= maxShells <= ${MAX_SHELLS_LIMIT}.`,
			);
		}

		const size = minShells + this.roll(maxShells - minShells + 1);
		const shells: Shell[] = Array.from({ length: size }, () => (this.roll(2) === 0 ? "live" : "blank"));
		if (this.mode === "unbiased" || size < 2)
		{
			return shells;
		}

		const first = shells[0];
		const allSame = shells.every((shell) => shell === first);
		if (!allSame || (this.mode === "softened" && this.roll(SOFTENED_KEEP_ODDS) === 0))
		{
			return shells;
		}

		shells[this.roll(size)] = OPPOSITE_SHELL[first];
		return shells;
	}

	/**
	 * Rolls each integer from `0` to `outcomes - 1` with equal probability.
	 *
	 * @throws {RangeError} If `outcomes` is not an integer in `[1, 2^32]`.
	 */
	roll(outcomes: number): number
	{
		if (!Number.isSafeInteger(outcomes) || outcomes < 1 || outcomes > UINT32_RANGE)
		{
			throw new RangeError("Roll outcomes must be an integer between 1 and 2^32.");
		}

		return rollUniformUint32(this.#nextUint32, outcomes);
	}
}
