import { describe, expect, it } from "vitest";
import {
  decideShot,
  type BotDecisionContext,
  type Roller,
} from "./decide-shot";

function ctx(
  live: number,
  blank: number,
  overrides: Partial<BotDecisionContext> = {},
): BotDecisionContext {
  return {
    live,
    blank,
    myHp: 3,
    enemyHp: 3,
    myRoundWins: 0,
    enemyRoundWins: 0,
    winsNeeded: 2,
    selfBlankStreak: 0,
    ...overrides,
  };
}

function fixedRoller(value: number): Roller {
  return { roll: () => value };
}

const NO_RNG: Roller = {
  roll(outcomes: number): number {
    throw new Error(`Expected no RNG roll, but roll(${outcomes}) was called.`);
  },
};

describe("decideShot", () => {
  it.each(["easy", "normal", "hard", "gambler"] as const)(
    "%s plays certain shots optimally without RNG",
    (difficulty) => {
      expect(decideShot(ctx(0, 2), difficulty, NO_RNG)).toBe("self");
      expect(decideShot(ctx(2, 0), difficulty, NO_RNG)).toBe("opponent");
    },
  );

  it("clueless coin-flips on every shot, including certain shells", () => {
    for (const c of [ctx(0, 3), ctx(3, 0), ctx(1, 2)]) {
      expect(decideShot(c, "clueless", fixedRoller(0))).toBe("opponent");
      expect(decideShot(c, "clueless", fixedRoller(1))).toBe("self");
    }
  });

  it("easy coin-flips on uncertain shots", () => {
    expect(decideShot(ctx(1, 4), "easy", fixedRoller(0))).toBe("opponent");
    expect(decideShot(ctx(4, 1), "easy", fixedRoller(1))).toBe("self");
  });

  it("normal shoots opponent when live >= blank, else self", () => {
    expect(decideShot(ctx(2, 2), "normal", NO_RNG)).toBe("opponent");
    expect(decideShot(ctx(3, 1), "normal", NO_RNG)).toBe("opponent");
    expect(decideShot(ctx(1, 2), "normal", NO_RNG)).toBe("self");
  });

  it("hard always shoots opponent on uncertain shots", () => {
    expect(decideShot(ctx(1, 5), "hard", NO_RNG)).toBe("opponent");
    expect(decideShot(ctx(2, 2), "hard", NO_RNG)).toBe("opponent");
  });

  describe("gambler", () => {
    const leading = { myRoundWins: 1, enemyRoundWins: 0, winsNeeded: 2 };
    const facingElimination = {
      myRoundWins: 0,
      enemyRoundWins: 1,
      winsNeeded: 2,
    };
    const decidingRound = { myRoundWins: 1, enemyRoundWins: 1, winsNeeded: 2 };

    function expectSelfChance(context: BotDecisionContext, pct: number): void {
      expect(decideShot(context, "gambler", fixedRoller(pct - 1))).toBe("self");
      expect(decideShot(context, "gambler", fixedRoller(pct))).toBe("opponent");
    }

    it("uses the 4-case HP table for 1L/1B regardless of match score", () => {
      for (const score of [{}, leading, decidingRound]) {
        expectSelfChance(ctx(1, 1, { myHp: 3, enemyHp: 3, ...score }), 70);
        expectSelfChance(ctx(1, 1, { myHp: 1, enemyHp: 1, ...score }), 50);
        expectSelfChance(ctx(1, 1, { myHp: 1, enemyHp: 3, ...score }), 20);
        expectSelfChance(ctx(1, 1, { myHp: 2, enemyHp: 1, ...score }), 80);
      }
    });

    it("never self-shoots at 1 HP (non-1L/1B) or when lives exceed 2:1", () => {
      for (const [live, blank] of [
        [1, 5],
        [2, 2],
        [2, 1],
      ] as const) {
        expect(
          decideShot(
            ctx(live, blank, { myHp: 1, ...leading, selfBlankStreak: 2 }),
            "gambler",
            NO_RNG,
          ),
        ).toBe("opponent");
      }
      for (const [live, blank] of [
        [3, 1],
        [5, 2],
      ] as const) {
        expect(
          decideShot(
            ctx(live, blank, {
              myHp: 3,
              enemyHp: 1,
              ...leading,
              selfBlankStreak: 3,
            }),
            "gambler",
            NO_RNG,
          ),
        ).toBe("opponent");
      }
    });

    it("scores neutral 3v3 chambers across the four shell-odds tiers", () => {
      expectSelfChance(ctx(2, 1), 10);
      expectSelfChance(ctx(2, 2), 20);
      expectSelfChance(ctx(1, 2), 25);
      expectSelfChance(ctx(1, 3), 75);
    });

    it("adjusts chance for HP lead, HP deficit, and close lethal (2v1 vs 3v1)", () => {
      expectSelfChance(ctx(2, 2, { myHp: 3, enemyHp: 2 }), 35);
      expectSelfChance(ctx(2, 2, { myHp: 2, enemyHp: 3 }), 10);
      expectSelfChance(ctx(2, 2, { myHp: 3, enemyHp: 1 }), 35);
      expectSelfChance(ctx(2, 2, { myHp: 2, enemyHp: 1 }), 10);
      expect(
        decideShot(ctx(2, 1, { myHp: 2, enemyHp: 1 }), "gambler", NO_RNG),
      ).toBe("opponent");
    });

    it("adjusts chance for match score and skips RNG when clamped to 0%", () => {
      expectSelfChance(ctx(1, 3, leading), 90);
      expectSelfChance(ctx(1, 3, facingElimination), 60);
      expectSelfChance(ctx(1, 3, decidingRound), 50);
      expectSelfChance(
        ctx(1, 3, { myRoundWins: 0, enemyRoundWins: 0, winsNeeded: 1 }),
        50,
      );
      expect(decideShot(ctx(2, 2, decidingRound), "gambler", NO_RNG)).toBe(
        "opponent",
      );
    });

    it("adds hot-streak bonus and enforces underdog (20%) and general (90%) caps", () => {
      expectSelfChance(ctx(2, 2, { selfBlankStreak: 1 }), 30);
      expectSelfChance(
        ctx(2, 1, { myHp: 3, enemyHp: 2, ...leading, selfBlankStreak: 3 }),
        20,
      );
      expectSelfChance(
        ctx(1, 4, { myHp: 3, enemyHp: 2, ...leading, selfBlankStreak: 3 }),
        90,
      );
    });
  });
});
