import { describe, expect, it, vi } from "vitest";
import { MAX_SHELLS_LIMIT } from "./config";
import { RandomDealer, type LoadoutMode } from "./dealer";
import { MAX_SEED, MIN_SEED, randomSeed, rollUniformUint32 } from "./prng";

const MODES: readonly LoadoutMode[] = ["guaranteed", "softened", "unbiased"];

type Roll = (outcomes: number) => number;

/**
 * Runs `deal` once for every possible sequence of rolls and sums the probability of each dealt firing order,
 * keyed by its shells joined with commas.
 */
function exactDistribution(deal: (roll: Roll) => readonly string[]): Map<string, number>
{
	const distribution = new Map<string, number>();
	const path: { choice: number; outcomes: number }[] = [];
	for (;;)
	{
		let depth = 0;
		let probability = 1;
		const shells = deal((outcomes) =>
		{
			if (depth === path.length)
			{
				path.push({ choice: 0, outcomes });
			}
			probability /= outcomes;
			return path[depth++].choice;
		});
		const key = shells.join(",");
		distribution.set(key, (distribution.get(key) ?? 0) + probability);

		while (path.length > 0 && path[path.length - 1].choice === path[path.length - 1].outcomes - 1)
		{
			path.pop();
		}
		if (path.length === 0)
		{
			return distribution;
		}
		path[path.length - 1].choice++;
	}
}

/** The total probability of the firing orders that hold fewer than `typeCount` types. */
function missingTypeChance(distribution: Map<string, number>, typeCount: number): number
{
	let chance = 0;
	for (const [key, probability] of distribution)
	{
		if (new Set(key.split(",")).size < typeCount)
		{
			chance += probability;
		}
	}
	return chance;
}

/** Expects every firing order of each dealt composition to be dealt, all with equal probability. */
function expectFairOrders(distribution: Map<string, number>): void
{
	const byComposition = new Map<string, number[]>();
	for (const [key, probability] of distribution)
	{
		const composition = key.split(",").sort().join(",");
		byComposition.set(composition, [...(byComposition.get(composition) ?? []), probability]);
	}

	for (const [composition, probabilities] of byComposition)
	{
		expect(probabilities).toHaveLength(orderCount(composition.split(",")));
		for (const probability of probabilities)
		{
			expect(probability).toBeCloseTo(probabilities[0], 12);
		}
	}
}

/** The number of distinct firing orders of `shells`. */
function orderCount(shells: readonly string[]): number
{
	const counts = new Map<string, number>();
	for (const shell of shells)
	{
		counts.set(shell, (counts.get(shell) ?? 0) + 1);
	}
	let count = factorial(shells.length);
	for (const typeCount of counts.values())
	{
		count /= factorial(typeCount);
	}
	return count;
}

function factorial(n: number): number
{
	return n <= 1 ? 1 : n * factorial(n - 1);
}

describe("RandomDealer", () =>
{
	it("deals guaranteed loadouts by default", () =>
	{
		expect(new RandomDealer().mode).toBe("guaranteed");
	});

	describe.each(MODES)("in %s mode", (mode) =>
	{
		it.each([
			{ limit: "minimum", sizeRoll: 0, shells: ["live", "blank"] },
			{ limit: "maximum", sizeRoll: 2, shells: ["live", "blank", "live", "live"] },
		])("keeps a draw holding both types at the $limit size", ({ sizeRoll, shells }) =>
		{
			const dealer = new RandomDealer({ mode });
			const roll = vi.spyOn(dealer, "roll")
				.mockReturnValue(0)
				.mockReturnValueOnce(sizeRoll)
				.mockReturnValueOnce(0)
				.mockReturnValueOnce(1);

			expect(dealer.dealLoadout(2, 4)).toEqual(shells);
			expect(roll.mock.calls).toEqual([[3], ...shells.map(() => [2])]);
		});

		it.each([
			{ flip: 0, shell: "live" },
			{ flip: 1, shell: "blank" },
		])("can deal a single $shell shell", ({ flip, shell }) =>
		{
			const dealer = new RandomDealer({ mode });
			const roll = vi.spyOn(dealer, "roll").mockReturnValueOnce(0).mockReturnValueOnce(flip);

			expect(dealer.dealLoadout(1, 1)).toEqual([shell]);
			expect(roll.mock.calls).toEqual([[1], [2]]);
		});

		it("replays identical rolls and loadouts for the same seed", () =>
		{
			const first = new RandomDealer({ mode, seed: 42 });
			const second = new RandomDealer({ mode, seed: 42 });

			expect(first.seed).toBe(42);
			expect(second.seed).toBe(42);
			for (let i = 0; i < 10; i++)
			{
				expect(first.roll(2)).toBe(second.roll(2));
				expect(first.dealLoadout(2, 8)).toEqual(second.dealLoadout(2, 8));
			}
		});
	});

	it.each([0, MIN_SEED, MAX_SEED])("accepts 32-bit boundary seed %i", (seed) =>
	{
		const a = new RandomDealer({ seed });
		const b = new RandomDealer({ seed });

		expect(a.seed).toBe(seed);
		expect(a.roll(2)).toBe(b.roll(2));
		expect(a.dealLoadout(2, 8)).toEqual(b.dealLoadout(2, 8));
	});

	it("normalizes -0 seed to 0 and produces distinct sequences for distinct seeds", () =>
	{
		expect(Object.is(new RandomDealer({ seed: -0 }).seed, 0)).toBe(true);

		const sequences = [0, 1, MIN_SEED, MAX_SEED].map((seed) =>
		{
			const dealer = new RandomDealer({ seed });
			return Array.from({ length: 12 }, () => dealer.roll(1000)).join(",");
		});
		expect(new Set(sequences).size).toBe(4);
	});

	it.each([1.5, NaN, Infinity, -Infinity, MAX_SEED + 1, MIN_SEED - 1])(
		"rejects invalid seed %s",
		(seed) =>
		{
			expect(() => new RandomDealer({ seed })).toThrow(RangeError);
		},
	);

	it("generates non-negative 31-bit integer seeds via randomSeed", () =>
	{
		for (let i = 0; i < 50; i++)
		{
			const seed = randomSeed();
			expect(Number.isInteger(seed)).toBe(true);
			expect(seed).toBeGreaterThanOrEqual(0);
			expect(seed).toBeLessThanOrEqual(MAX_SEED);
		}
	});

	it("flips one random shell on a one-type draw in guaranteed mode", () =>
	{
		const dealer = new RandomDealer({ mode: "guaranteed" });
		const roll = vi.spyOn(dealer, "roll").mockReturnValue(0);

		expect(dealer.dealLoadout(2, 4)).toEqual(["blank", "live"]);
		expect(roll.mock.calls).toEqual([[3], [2], [2], [2]]);
	});

	it.each([
		{ keepRoll: 0, outcome: "keeps", shells: ["live", "live"], calls: [[3], [2], [2], [8]] },
		{ keepRoll: 1, outcome: "repairs", shells: ["blank", "live"], calls: [[3], [2], [2], [8], [2]] },
	])("$outcome a one-type draw in softened mode when the 1-in-8 roll is $keepRoll", ({ keepRoll, shells, calls }) =>
	{
		const dealer = new RandomDealer({ mode: "softened" });
		const roll = vi.spyOn(dealer, "roll")
			.mockReturnValue(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(0)
			.mockReturnValueOnce(keepRoll);

		expect(dealer.dealLoadout(2, 4)).toEqual(shells);
		expect(roll.mock.calls).toEqual(calls);
	});

	it("keeps a one-type draw in unbiased mode", () =>
	{
		const dealer = new RandomDealer({ mode: "unbiased" });
		const roll = vi.spyOn(dealer, "roll").mockReturnValue(0);

		expect(dealer.dealLoadout(2, 4)).toEqual(["live", "live"]);
		expect(roll.mock.calls).toEqual([[3], [2], [2]]);
	});

	it("deals the requested number of shells when both limits are equal", () =>
	{
		const shells = new RandomDealer().dealLoadout(30, 30);

		expect(shells).toHaveLength(30);
		expect([...new Set(shells)].sort()).toEqual(["blank", "live"]);
	});

	it.each([
		[3, 2],
		[0, 2],
		[1.5, 1.5],
		[1, MAX_SHELLS_LIMIT + 1],
		[MAX_SHELLS_LIMIT + 1, MAX_SHELLS_LIMIT + 1],
	])("rejects shell limits of %s to %s", (min, max) =>
	{
		expect(() => new RandomDealer().dealLoadout(min, max)).toThrow(RangeError);
	});

	it("discards values in the modulo-bias tail in rollUniformUint32", () =>
	{
		const values = [0xffffffff, 4];
		const nextUint32 = vi.fn(() => values.shift() ?? 0);

		expect(rollUniformUint32(nextUint32, 3)).toBe(1);
		expect(nextUint32).toHaveBeenCalledTimes(2);
	});

	it("returns zero when a roll has one possible outcome and accepts 2^32 outcomes", () =>
	{
		const dealer = new RandomDealer({ seed: 42 });
		expect(dealer.roll(1)).toBe(0);
		const roll = dealer.roll(2 ** 32);
		expect(Number.isInteger(roll)).toBe(true);
		expect(roll).toBeGreaterThanOrEqual(0);
		expect(roll).toBeLessThan(2 ** 32);
	});

	it.each([0, -1, 1.5, Infinity, 2 ** 32 + 1, 2 ** 48])("rejects a roll with %s possible outcomes", (outcomes) =>
	{
		expect(() => new RandomDealer().roll(outcomes)).toThrow(RangeError);
	});
});

describe("RandomDealer odds", () =>
{
	/** Deals `minShells` to `maxShells` shells in `mode`, taking every random choice from `roll`. */
	function dealWith(mode: LoadoutMode, minShells: number, maxShells = minShells): (roll: Roll) => readonly string[]
	{
		return (roll) =>
		{
			const dealer = new RandomDealer({ mode });
			dealer.roll = roll;
			return dealer.dealLoadout(minShells, maxShells);
		};
	}

	describe.each([2, 3, 4, 5])("with %i shells", (size) =>
	{
		const unbiasedChance = 2 ** (1 - size);
		const oneTypeChance: Record<LoadoutMode, number> = {
			guaranteed: 0,
			softened: unbiasedChance / 8,
			unbiased: unbiasedChance,
		};

		it.each(MODES)("deals a one-type loadout at the expected rate in %s mode", (mode) =>
		{
			const distribution = exactDistribution(dealWith(mode, size));

			expect([...distribution.values()].reduce((sum, probability) => sum + probability)).toBeCloseTo(1, 12);
			expect(missingTypeChance(distribution, 2)).toBeCloseTo(oneTypeChance[mode], 12);
		});

		it.each(MODES)("makes every firing order of a composition equally likely in %s mode", (mode) =>
		{
			expectFairOrders(exactDistribution(dealWith(mode, size)));
		});
	});

	it.each<{ mode: LoadoutMode; expected: readonly number[] }>([
		{ mode: "unbiased", expected: [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16] },
		{ mode: "guaranteed", expected: [0, 5 / 16, 6 / 16, 5 / 16, 0] },
		{ mode: "softened", expected: [1 / 128, 39 / 128, 48 / 128, 39 / 128, 1 / 128] },
	])("deals the exact 4-shell live-count distribution in $mode mode", ({ mode, expected }) =>
	{
		const distribution = exactDistribution(dealWith(mode, 4));
		const byLiveCount = [0, 0, 0, 0, 0];
		for (const [key, probability] of distribution)
		{
			const liveCount = key.split(",").filter((shell) => shell === "live").length;
			byLiveCount[liveCount] += probability;
		}

		for (let live = 0; live <= 4; live++)
		{
			expect(byLiveCount[live]).toBeCloseTo(expected[live], 12);
		}
	});

	it.each(MODES)("picks every loadout size uniformly between minShells and maxShells in %s mode", (mode) =>
	{
		const distribution = exactDistribution(dealWith(mode, 2, 4));
		const bySize = new Map<number, number>();
		for (const [key, probability] of distribution)
		{
			const size = key.split(",").length;
			bySize.set(size, (bySize.get(size) ?? 0) + probability);
		}

		expect([...bySize.keys()].sort()).toEqual([2, 3, 4]);
		for (const probability of bySize.values())
		{
			expect(probability).toBeCloseTo(1 / 3, 12);
		}
	});
});
