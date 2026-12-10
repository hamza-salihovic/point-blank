import {
  makeBotId,
  type BotDifficulty,
  type BotId,
  type GameUpdate,
  type PerPlayer,
  type PlayerId,
  type ShellCounts,
  type ShotTarget,
} from "@pointblank/shared";
import { RandomDealer } from "../engine";
import { decideShot, type Roller } from "./decide-shot";

/** Tunable millisecond ranges for bot turn pacing (`min(base + transition + hesitation, maxDelayMs)`). */
export const BOT_PACING = {
  base: { min: 700, max: 1400 },
  reloadTransition: { min: 600, max: 1000 },
  roundTransition: { min: 1100, max: 1700 },
  riskyShotHesitation: { min: 300, max: 1600 },
  riskyShotMargin: 0.15,
  maxDelayMs: 60_000,
} as const;

const HESITATING_DIFFICULTIES: ReadonlySet<BotDifficulty> = new Set([
  "easy",
  "normal",
  "gambler",
]);

type BotMatchStatus = "uninitialized" | "running" | "ended";

/**
 * Single-player AI opponent that observes only public `GameUpdate[]` events,
 * picks shots via `decideShot`, and computes randomized thinking delays.
 */
export class Bot {
  readonly difficulty: BotDifficulty;
  readonly botId: BotId;
  readonly #roller: Roller;

  #status: BotMatchStatus = "uninitialized";
  #opponentId: PlayerId | null = null;
  #maxRounds = 0;
  #round = 0;
  #hp: Record<PlayerId, number> = {};
  #roundWins: Record<PlayerId, number> = {};
  #shellCounts = { live: 0, blank: 0 };
  #isMyTurn = false;
  #selfBlankStreak = 0;

  constructor(
    difficulty: BotDifficulty,
    roller: Roller = new RandomDealer(),
  ) {
    this.botId = makeBotId(difficulty);
    this.difficulty = difficulty;
    this.#roller = roller;
  }

  get status(): BotMatchStatus {
    return this.#status;
  }

  get round(): number {
    return this.#round;
  }

  get hp(): PerPlayer<number> {
    return this.#hp;
  }

  get roundWins(): PerPlayer<number> {
    return this.#roundWins;
  }

  get shellCounts(): ShellCounts {
    return this.#shellCounts;
  }

  get isMyTurn(): boolean {
    return this.#isMyTurn;
  }

  get selfBlankStreak(): number {
    return this.#selfBlankStreak;
  }

  /** Folds newly broadcast public updates into the bot's observed match state. */
  observe(updates: readonly GameUpdate[]): void {
    for (const update of updates) {
      switch (update.type) {
        case "match_start": {
          const [first, second] = update.players;
          if (first !== this.botId && second !== this.botId) {
            throw new Error(`Match roster does not include ${this.botId}.`);
          }
          this.#status = "running";
          this.#opponentId = first === this.botId ? second : first;
          this.#maxRounds = update.maxRounds;
          this.#roundWins = { [first]: 0, [second]: 0 };
          break;
        }

        case "round_start":
          this.#round = update.round;
          this.#hp = { ...update.hp };
          this.#shellCounts = { live: 0, blank: 0 };
          this.#isMyTurn = false;
          this.#selfBlankStreak = 0;
          break;

        case "loadout_announcement":
          this.#shellCounts = { ...update.shellCounts };
          this.#selfBlankStreak = 0;
          break;

        case "shot_outcome": {
          const remaining = this.#shellCounts[update.shell] - 1;
          if (remaining < 0) {
            throw new Error(
              `Observed "${update.shell}" shot with no ${update.shell} shells remaining.`,
            );
          }
          const wasUncertain =
            this.#shellCounts.live > 0 && this.#shellCounts.blank > 0;
          this.#shellCounts[update.shell] = remaining;
          this.#hp[update.targetId] = update.targetHp;
          this.#selfBlankStreak =
            wasUncertain &&
            update.shooterId === this.botId &&
            update.targetId === this.botId &&
            update.shell === "blank"
              ? this.#selfBlankStreak + 1
              : 0;
          break;
        }

        case "round_end":
          this.#roundWins[update.winnerId] =
            (this.#roundWins[update.winnerId] ?? 0) + 1;
          this.#isMyTurn = false;
          this.#selfBlankStreak = 0;
          break;

        case "turn_start":
          this.#isMyTurn = update.playerId === this.botId;
          break;

        case "match_end":
          this.#status = "ended";
          this.#isMyTurn = false;
          this.#selfBlankStreak = 0;
          break;
      }
    }
  }

  /** Chooses a target for the bot's current turn. Throws if not ready to act. */
  chooseTarget(): ShotTarget {
    if (
      this.#status !== "running" ||
      this.#opponentId === null ||
      !this.#isMyTurn
    ) {
      throw new Error("Cannot choose a target when it is not the bot's turn.");
    }

    return decideShot(
      {
        live: this.#shellCounts.live,
        blank: this.#shellCounts.blank,
        myHp: this.#hp[this.botId] ?? 0,
        enemyHp: this.#hp[this.#opponentId] ?? 0,
        myRoundWins: this.#roundWins[this.botId] ?? 0,
        enemyRoundWins: this.#roundWins[this.#opponentId] ?? 0,
        winsNeeded: Math.floor(this.#maxRounds / 2) + 1,
        selfBlankStreak: this.#selfBlankStreak,
      },
      this.difficulty,
      this.#roller,
    );
  }

  /** Computes a randomized thinking delay (ms) for the upcoming shot. */
  thinkingDelayMs(lastUpdates: readonly GameUpdate[]): number {
    let delayMs = this.#rollInRange(BOT_PACING.base);

    if (
      lastUpdates.some(
        (u) => u.type === "match_start" || u.type === "round_end",
      )
    ) {
      delayMs += this.#rollInRange(BOT_PACING.roundTransition);
    } else if (lastUpdates.some((u) => u.type === "loadout_announcement")) {
      delayMs += this.#rollInRange(BOT_PACING.reloadTransition);
    }

    const { live, blank } = this.#shellCounts;
    if (
      HESITATING_DIFFICULTIES.has(this.difficulty) &&
      live > 0 &&
      blank > 0 &&
      Math.abs(live / (live + blank) - 0.5) < BOT_PACING.riskyShotMargin
    ) {
      delayMs += this.#rollInRange(BOT_PACING.riskyShotHesitation);
    }

    return Math.min(delayMs, BOT_PACING.maxDelayMs);
  }

  #rollInRange({ min, max }: { readonly min: number; readonly max: number }): number {
    return min + this.#roller.roll(max - min + 1);
  }
}
