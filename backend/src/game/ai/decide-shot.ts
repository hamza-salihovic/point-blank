import type { BotDifficulty, ShotTarget } from "@pointblank/shared";

/**
 * Structural subset of `Dealer` - reuses `RandomDealer` in production without
 * duplicating RNG code while keeping bot rolls independent from match deals.
 */
export interface Roller {
  /** Returns a uniform integer in `[0, outcomes - 1]`. */
  roll(outcomes: number): number;
}

/** Tunable `gambler` parameters. Percentages are integers in `[0, 100]`. */
const GAMBLER_CONFIG = {
  // 1L/1B Russian Roulette self-shot chances (%)
  rouletteBothAboveOneHpPct: 70,
  rouletteBothAtOneHpPct: 50,
  rouletteBotAtOneHpPct: 20,
  rouletteEnemyAtOneHpPct: 80,

  // Shell-odds ratio boundaries and base self-shot chances (%)
  maxUnderdogLiveRatio: 2,
  strongBlankRatio: 2,
  baseUnderdogChancePct: 10,
  baseEqualShellsChancePct: 20,
  baseMildBlankChancePct: 25,
  baseStrongBlankChancePct: 75,

  // Additive situational modifiers (%)
  hpLeadBonusPct: 15,
  hpCautionPenaltyPct: 10,
  leadingRoundsBonusPct: 15,
  facingEliminationPenaltyPct: 15,
  decidingRoundPenaltyPct: 25,
  hotStreakBonusPct: 10,

  // Self-shot probability caps (%)
  maxUnderdogChancePct: 20,
  maxSelfShotChancePct: 90,
} as const;

/** Public match facts used to decide a single shot. */
export type BotDecisionContext = {
  readonly live: number;
  readonly blank: number;
  readonly myHp: number;
  readonly enemyHp: number;
  readonly myRoundWins: number;
  readonly enemyRoundWins: number;
  readonly winsNeeded: number;
  readonly selfBlankStreak: number;
};

/**
 * Pure shot-decision function for all bot difficulties.
 *
 * - `clueless`: 50/50 coin flip on every shot (ignores certain shells).
 * - All other modes play certain shots optimally (`live === 0` -> `"self"`, `blank === 0` -> `"opponent"`).
 * - `easy`: 50/50 coin flip on uncertain shots.
 * - `normal`: shoots `"opponent"` when `live >= blank`, otherwise `"self"`.
 * - `hard`: always shoots `"opponent"` on uncertain shots (DP-optimal for base rules).
 * - `gambler`: risk-taking variant driven by a `1L/1B` HP table plus an additive risk score.
 */
export function decideShot(
  context: BotDecisionContext,
  difficulty: BotDifficulty,
  rng: Roller,
): ShotTarget {
  if (difficulty === "clueless") {
    return coinFlip(rng);
  }

  if (context.live === 0) {
    return "self";
  }
  if (context.blank === 0) {
    return "opponent";
  }

  switch (difficulty) {
    case "easy":
      return coinFlip(rng);
    case "normal":
      return context.live >= context.blank ? "opponent" : "self";
    case "hard":
      return "opponent";
    case "gambler":
      return decideGamblerShot(context, rng);
  }
}

/**
 * Uncertain-shot strategy for `gambler` (flat additive risk score):
 * 1. `1L/1B` Russian Roulette: 4-case HP table (70 / 50 / 20 / 80%).
 * 2. Hard guards: `myHp === 1` or `live > 2 * blank` -> `"opponent"` (no RNG).
 * 3. Base self-shot chance by shell odds (10 / 20 / 25 / 75%).
 * 4. Flat additive modifiers for HP cushion, match score (leading / elimination / decider),
 *    and consecutive self-blank streak.
 * 5. Clamped to `[0, 20]` on underdog (`live > blank`) shots and `[0, 90]` otherwise.
 */
function decideGamblerShot(
  context: BotDecisionContext,
  rng: Roller,
): ShotTarget {
  const {
    live,
    blank,
    myHp,
    enemyHp,
    myRoundWins,
    enemyRoundWins,
    winsNeeded,
    selfBlankStreak,
  } = context;

  if (live === 1 && blank === 1) {
    return rollPercent(rng, rouletteSelfShotChance(myHp, enemyHp))
      ? "self"
      : "opponent";
  }

  if (myHp === 1 || live > GAMBLER_CONFIG.maxUnderdogLiveRatio * blank) {
    return "opponent";
  }

  let chancePct = baseSelfShotChance(live, blank);

  const closeLethal = enemyHp === 1 && myHp - enemyHp < 2;
  if (myHp < enemyHp || closeLethal) {
    chancePct -= GAMBLER_CONFIG.hpCautionPenaltyPct;
  } else if (myHp > enemyHp) {
    chancePct += GAMBLER_CONFIG.hpLeadBonusPct;
  }

  const facingElimination = enemyRoundWins === winsNeeded - 1;
  const isDecidingRound = facingElimination && myRoundWins === winsNeeded - 1;
  if (myRoundWins > enemyRoundWins) {
    chancePct += GAMBLER_CONFIG.leadingRoundsBonusPct;
  } else if (isDecidingRound) {
    chancePct -= GAMBLER_CONFIG.decidingRoundPenaltyPct;
  } else if (facingElimination) {
    chancePct -= GAMBLER_CONFIG.facingEliminationPenaltyPct;
  }

  chancePct += GAMBLER_CONFIG.hotStreakBonusPct * selfBlankStreak;

  const capPct =
    live > blank
      ? GAMBLER_CONFIG.maxUnderdogChancePct
      : GAMBLER_CONFIG.maxSelfShotChancePct;
  chancePct = Math.min(capPct, Math.max(0, chancePct));

  return chancePct > 0 && rollPercent(rng, chancePct) ? "self" : "opponent";
}

function rouletteSelfShotChance(myHp: number, enemyHp: number): number {
  if (myHp === 1 && enemyHp === 1) {
    return GAMBLER_CONFIG.rouletteBothAtOneHpPct;
  }
  if (myHp === 1) {
    return GAMBLER_CONFIG.rouletteBotAtOneHpPct;
  }
  if (enemyHp === 1) {
    return GAMBLER_CONFIG.rouletteEnemyAtOneHpPct;
  }
  return GAMBLER_CONFIG.rouletteBothAboveOneHpPct;
}

function baseSelfShotChance(live: number, blank: number): number {
  if (live > blank) {
    return GAMBLER_CONFIG.baseUnderdogChancePct;
  }
  if (live === blank) {
    return GAMBLER_CONFIG.baseEqualShellsChancePct;
  }
  if (blank > GAMBLER_CONFIG.strongBlankRatio * live) {
    return GAMBLER_CONFIG.baseStrongBlankChancePct;
  }
  return GAMBLER_CONFIG.baseMildBlankChancePct;
}

function coinFlip(rng: Roller): ShotTarget {
  return rng.roll(2) === 0 ? "opponent" : "self";
}

function rollPercent(rng: Roller, chancePct: number): boolean {
  return rng.roll(100) < chancePct;
}
