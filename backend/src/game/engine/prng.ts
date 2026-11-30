import { randomInt } from "node:crypto";

/** Minimum signed 32-bit integer seed (matches PostgreSQL `Match.seed Int`). */
export const MIN_SEED = -(2 ** 31);

/** Maximum signed 32-bit integer seed (matches PostgreSQL `Match.seed Int`). */
export const MAX_SEED = 2 ** 31 - 1;

/** Number of distinct unsigned 32-bit values (`2^32`), also the upper bound on `roll(outcomes)`. */
export const UINT32_RANGE = 0x1_0000_0000;

/**
 * Generates a cryptographically random non-negative 31-bit integer seed (`0` to `2^31 - 1`)
 * suitable for `RandomDealer` and PostgreSQL `Int` (`Match.seed`).
 *
 * @returns A fresh integer seed in `[0, MAX_SEED]`.
 */
export function randomSeed(): number
{
	return randomInt(0, MAX_SEED + 1);
}

/**
 * Creates a deterministic Mulberry32 32-bit pseudo-random number generator.
 *
 * JavaScript numbers are 64-bit floats, so bitwise operators (`| 0`, `>>>`, `^`) and `Math.imul`
 * are used to perform exact 32-bit integer arithmetic that wraps cleanly on overflow.
 *
 * On each call, the returned function:
 * 1. Advances `state` by a fixed odd constant (`0x6d2b79f5`) modulo `2^32`, which guarantees
 *    `state` cycles through all `2^32` integers before repeating (and never stalls at `0`).
 * 2. Runs two XOR-shift and 32-bit multiply mixing rounds ("avalanche") so changing even a
 *    single bit in the seed scrambles all 32 output bits.
 * 3. Reinterprets the mixed 32-bit bits as an unsigned integer via `>>> 0`.
 *
 * @param seed - Initial 32-bit integer seed. Same seed always produces the exact same sequence.
 * @returns A stateful generator function returning the next unsigned 32-bit integer in `[0, 2^32 - 1]`.
 */
export function createMulberry32(seed: number): () => number
{
	// Force `seed` into a signed 32-bit integer (also normalizes `-0` to `0`).
	let state = seed | 0;
	return () =>
	{
		// Step 1: advance state by a large odd constant (wraps at 32 bits -> full 2^32 period).
		state = (state + 0x6d2b79f5) | 0;

		// Step 2: first mixing round. XOR upper bits down (`>>> 15`) and multiply in 32-bit math
		// (`1 | state` forces an odd multiplier so multiplication stays bijective and loses no bits).
		let t = Math.imul(state ^ (state >>> 15), 1 | state);

		// Step 3: second mixing round to spread bit changes evenly across all 32 bits.
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

		// Step 4: final high-to-low XOR mix, then `>>> 0` converts signed int32 to unsigned uint32.
		return (t ^ (t >>> 14)) >>> 0;
	};
}

/**
 * Rolls a uniform integer in `[0, outcomes - 1]` using a 32-bit unsigned generator (AI-implemented).
 *
 * Plain `nextUint32() % outcomes` has a slight modulo bias whenever `2^32` is not evenly
 * divisible by `outcomes`: for example, `2^32 % 3 === 1`, so `0` would appear one extra time
 * out of `4,294,967,296` values (`0xffffffff` maps to `0`).
 *
 * Rejection sampling fixes this by computing `limit`, the largest multiple of `outcomes` that
 * fits in `2^32`, and re-rolling any value `>= limit`. Every remaining value in `[0, limit - 1]`
 * maps onto `[0, outcomes - 1]` the exact same number of times.
 *
 * @param nextUint32 - Generator returning uniform unsigned 32-bit integers in `[0, 2^32 - 1]`.
 * @param outcomes - Number of equally likely outcomes (caller must validate `1 <= outcomes <= 2^32`).
 * @returns A uniform integer in `[0, outcomes - 1]`.
 */
export function rollUniformUint32(nextUint32: () => number, outcomes: number): number
{
	// Largest multiple of `outcomes` <= 2^32; the tail `[limit, 2^32 - 1]` is discarded.
	const limit = UINT32_RANGE - (UINT32_RANGE % outcomes);
	let value: number;
	do
	{
		value = nextUint32();
	} while (value >= limit);
	return value % outcomes;
}
