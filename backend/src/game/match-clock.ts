import type { PlayerId, Roster } from "./engine";

// The turn clock and away budget of one match (#78), as pure state: every method takes the
// time explicitly and nothing here schedules anything. Match owns the timers and asks this
// class when they should fire. Times are on the caller's clock, which only has to move forward.

// Injected, like the dealer, so tests can shorten every length
export const MATCH_CLOCK = Symbol("MATCH_CLOCK");

export type MatchClockConfig = {
  // Time for each action of the player on turn
  readonly turnMs: number;
  // Extra time for a round's first turn, while the client shows the round banner
  readonly roundHeadStartMs: number;
  // Away time per player per match, shared by all of that player's drops
  readonly awayBudgetMs: number;
  // The least a drop costs, however short: without it a client dropping and returning every few
  // milliseconds could pause the match thousands of times on one budget
  readonly minAwayChargeMs: number;
};

export const DEFAULT_MATCH_CLOCK: MatchClockConfig = Object.freeze({
  turnMs: 45_000,
  roundHeadStartMs: 5_000,
  awayBudgetMs: 30_000,
  minAwayChargeMs: 2_000,
});

// A player's timeouts in a row that forfeit the match; only their own shot resets the count
export const TIMEOUTS_TO_FORFEIT = 2;

type Turn =
  | { readonly playerId: PlayerId; readonly deadline: number } // running
  | { readonly playerId: PlayerId; readonly remaining: number }; // frozen while someone is away

type Deadline = { readonly kind: "turn" | "away"; readonly playerId: PlayerId; readonly at: number };

export class MatchClock {
  private turn: Turn | null = null;
  private turns = 0;
  private readonly awaySince = new Map<PlayerId, number>();
  private readonly budget = new Map<PlayerId, number>();
  private readonly timeouts = new Map<PlayerId, number>();

  constructor(
    private readonly config: MatchClockConfig,
    players: Roster,
  ) {
    for (const player of players) {
      this.budget.set(player, config.awayBudgetMs);
      this.timeouts.set(player, 0);
    }
  }

  // On the caller's clock; null when stopped or while anyone is away
  get deadline(): number | null {
    return this.turn && "deadline" in this.turn ? this.turn.deadline : null;
  }

  // The turn time left at `now`, floored at 0; null when stopped or while anyone is away
  remainingAt(now: number): number | null {
    const deadline = this.deadline;
    return deadline === null ? null : Math.max(0, deadline - now);
  }

  // Only the earliest deadline matters. While away, a later drop can run out first if that
  // player already spent part of their budget. Equal deadlines keep the original drop order.
  get nextDeadline(): Deadline | null {
    if (this.turn && "deadline" in this.turn) {
      return { kind: "turn", playerId: this.turn.playerId, at: this.turn.deadline };
    }
    let first: Deadline | null = null;
    for (const [playerId, since] of this.awaySince) {
      const at = since + (this.budget.get(playerId) ?? 0);
      if (!first || at < first.at) {
        first = { kind: "away", playerId, at };
      }
    }
    return first;
  }

  // Who is away, in the order they dropped: the clock is frozen while anyone is
  get awayPlayers(): PlayerId[] {
    return [...this.awaySince.keys()];
  }

  // The current turn's number, from 1: a turn the same player keeps after a blank at themselves
  // is a new turn, a freeze is not. Clients send it with game:shoot, so a click meant for a turn
  // that is over can't fire into the next one. null when stopped.
  get turnNumber(): number | null {
    return this.turn ? this.turns : null;
  }

  startTurn(playerId: PlayerId, now: number, roundStart: boolean): void {
    const length = this.config.turnMs + (roundStart ? this.config.roundHeadStartMs : 0);
    this.turn = this.awaySince.size > 0
      ? { playerId, remaining: length }
      : { playerId, deadline: now + length };
    this.turns++;
  }

  // The player shot on their own: their timeouts in a row start over
  resetTimeouts(playerId: PlayerId): void {
    this.timeouts.set(playerId, 0);
  }

  // Returns the player's timeouts in a row, this one included
  timedOut(playerId: PlayerId): number {
    const count = (this.timeouts.get(playerId) ?? 0) + 1;
    this.timeouts.set(playerId, count);
    return count;
  }

  // The away time the player has left at `now`, floored at 0; null while they are not away
  awayRemainingAt(playerId: PlayerId, now: number): number | null {
    const since = this.awaySince.get(playerId);
    if (since === undefined) {
      return null;
    }
    // A clock that went backwards spends nothing rather than refunding
    return Math.max(0, (this.budget.get(playerId) ?? 0) - Math.max(0, now - since));
  }

  // Freezes the clock and returns how much away time the player has left. For a player who is
  // already away it changes nothing: restarting their drop would forgive the time already spent.
  // A player with no away time left is not away at all, so nothing freezes: there is nobody to
  // wait for, and the owner ends their match.
  startAway(playerId: PlayerId, now: number): number {
    const already = this.awayRemainingAt(playerId, now);
    if (already !== null) {
      return already;
    }
    const budget = this.budget.get(playerId) ?? 0;
    if (budget <= 0) {
      return 0;
    }
    this.awaySince.set(playerId, now);
    if (this.turn && "deadline" in this.turn) {
      this.turn = { playerId: this.turn.playerId, remaining: Math.max(0, this.turn.deadline - now) };
    }
    return budget;
  }

  // Charges the time away to the player's budget. Once nobody is away, the clock resumes with
  // the time it had left: never a fresh turnMs, or dropping and returning would buy time.
  endAway(playerId: PlayerId, now: number): void {
    const since = this.awaySince.get(playerId);
    if (since === undefined) {
      return;
    }
    this.awaySince.delete(playerId);
    // A clock that went backwards charges nothing rather than refunding; a drop costs at least
    // minAwayChargeMs
    const charge = Math.max(this.config.minAwayChargeMs, Math.max(0, now - since));
    this.budget.set(playerId, Math.max(0, (this.budget.get(playerId) ?? 0) - charge));
    if (this.awaySince.size === 0 && this.turn && "remaining" in this.turn) {
      this.turn = { playerId: this.turn.playerId, deadline: now + this.turn.remaining };
    }
  }

  // The match is over: no turn, and nobody to wait for
  stop(): void {
    this.turn = null;
    this.awaySince.clear();
  }
}
