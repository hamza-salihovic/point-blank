import {
  gamePlayerDisconnectedSchema,
  gamePlayerReconnectedSchema,
  gameSnapshotSchema,
  gameUpdatesSchema,
  type GamePlayerDisconnectedPayload,
  type GamePlayerReconnectedPayload,
  type GameSnapshotPayload,
  type GameUpdate,
  type GameUpdatesPayload,
  type MatchEnd,
  type ShotTarget,
} from "@pointblank/shared";
import type { BotSession } from "./ai";
import { GameEngine, type ActionError, type Dealer, type PlayerId, type Roster } from "./engine";
import { MatchClock, TIMEOUTS_TO_FORFEIT, type MatchClockConfig } from "./match-clock";

// Socket handlers and timer callbacks measure deadlines on the same monotonic clock.
export function nowMs(): number {
  return Math.round(performance.now());
}

// What a match needs of the AI player in its roster (#23)
export type MatchBot = Pick<BotSession, "botId" | "receive" | "pause" | "resume" | "dispose">;

// The owner resolves a deadline synchronously, either from the timer or before a late action.
// These callbacks can run outside a Nest handler, so an implementation must not throw.
export type MatchEvents = {
  // The player on turn ran out of time: shoot them at themselves, or, when `forfeits`, end the
  // match by forfeit (their second timeout in a row)
  turnRanOut(playerId: PlayerId, forfeits: boolean, now: number): void;
  // An away player's budget ran out: they forfeit
  awayRanOut(playerId: PlayerId): void;
};

export type MatchSetup = {
  readonly id: string;
  // The lobby room the match is played in
  readonly roomId: string;
  readonly roster: Roster;
  readonly dealer: Dealer;
  readonly clock: MatchClockConfig;
  // The AI player, when one of the roster is a bot: it waits while anyone is away, and the
  // match disposes it
  readonly bot?: MatchBot;
};

// Why a shot was not fired: the engine's refusal, the match waiting for someone away, or a
// shot for a turn that is over
export type ShotRefusal = ActionError | "match_paused" | "turn_over";

export type ShotResult =
  | { readonly ok: true; readonly payload: GameUpdatesPayload }
  | { readonly ok: false; readonly error: ShotRefusal };

// One running match (#78): the engine, its turn clock and away budgets, its bot if it has one,
// and every timer the match holds. Every engine batch goes through here, so the clock always
// follows the engine. One timer waits for the turn or the earliest away deadline. Times are
// explicit, on a clock that only moves forward.
export class Match {
  readonly id: string;
  readonly roomId: string;
  private readonly engine: GameEngine;
  private readonly clock: MatchClock;
  // The engine's opening batch, until open() applies it
  private opening: readonly GameUpdate[] | null;
  private timer: NodeJS.Timeout | undefined;
  // Dropped once disposed, so it is disposed exactly once
  private bot: MatchBot | undefined;
  private disposed = false;

  // Deals the opening round, but arms no timer until open(): store the match first, so whatever
  // fails after the first timer is armed can still find the match and dispose it
  constructor(
    { id, roomId, roster, dealer, clock, bot }: MatchSetup,
    private readonly events: MatchEvents,
  ) {
    const { engine, updates } = GameEngine.start(roster, undefined, dealer);
    this.id = id;
    this.roomId = roomId;
    this.engine = engine;
    this.opening = updates;
    this.clock = new MatchClock(clock, roster);
    this.bot = bot;
  }

  // The dealer's seed, server-side only (server log and matchStarted); never sent to clients
  get seed(): number | null {
    return this.engine.seed;
  }

  // Shots are refused while anyone is away
  private get isPaused(): boolean {
    return this.clock.awayPlayers.length > 0;
  }

  turnRemainingAt(now: number): number | null {
    return this.clock.remainingAt(now);
  }

  // Starts the first turn's clock and returns the opening game:updates payload
  open(now: number): GameUpdatesPayload {
    if (!this.opening) {
      throw new Error(`Match ${this.id} is already open`);
    }
    const payload = this.advance(this.opening, now);
    this.opening = null;
    this.armTimer(now);
    return payload;
  }

  // A shot the player sent for `turn`. Refused while anyone is away, then when `turn` is over: a
  // click sent just before a timeout shot must not fire into a turn the player hasn't seen yet.
  // An ended match has no turn, and the engine says why it refuses the shot.
  playerShot(playerId: PlayerId, target: ShotTarget, turn: number, now: number): ShotResult {
    if (this.resolveDeadline(now)) {
      return { ok: false, error: "turn_over" };
    }
    if (this.isPaused) {
      return { ok: false, error: "match_paused" };
    }
    const current = this.clock.turnNumber;
    if (current !== null && turn !== current) {
      return { ok: false, error: "turn_over" };
    }
    return this.fire(playerId, target, now, false);
  }

  // The server's shot for a player whose turn ran out: always at themselves. It needs neither
  // of playerShot's checks: the turn timer only runs while nobody is away, for the current turn.
  timeoutShot(playerId: PlayerId, now: number): ShotResult {
    return this.fire(playerId, "self", now, true);
  }

  // The bot's shot. It needs no turn number: the bot acts on the last turn it was shown, and
  // every batch shown to it after that, or anyone going away, cancels its pending shot.
  botShot(target: ShotTarget, now: number): ShotResult {
    if (!this.bot) {
      throw new Error(`Match ${this.id} has no bot`);
    }
    if (this.resolveDeadline(now)) {
      return { ok: false, error: "turn_over" };
    }
    if (this.isPaused) {
      return { ok: false, error: "match_paused" };
    }
    return this.fire(this.bot.botId, target, now, false);
  }

  // Shows the bot, if any, a batch the room was just sent, so it can take its turn. The owner
  // calls it after the broadcast, never while a shot is played: a bot that fails here reports
  // to its owner, who ends the match, and that must not happen halfway through a shot.
  showBot(updates: readonly GameUpdate[]): void {
    this.bot?.receive(updates);
  }

  // Lets the bot play on once nobody is away. The owner calls it after seating whoever came back,
  // never inside endAway: a bot that fails to resume reports to its owner, who ends the match, and
  // the returning player must already be in the room to hear that.
  resumeBot(): void {
    if (!this.isPaused) {
      this.bot?.resume();
    }
  }

  // Only an own shot resets the player's timeouts in a row
  private fire(playerId: PlayerId, target: ShotTarget, now: number, timedOut: boolean): ShotResult {
    // Disarmed while the shot is played: the timer must not fire into the turn this shot ends,
    // even if playing it ever awaits. Every way out arms it again for whatever turn is current.
    this.disarmTimer();
    try {
      const result = this.engine.shoot(playerId, target);
      if (!result.ok) {
        return result;
      }
      if (!timedOut) {
        this.clock.resetTimeouts(playerId);
      }
      return { ok: true, payload: this.advance(result.updates, now, timedOut) };
    } finally {
      this.armTimer(now);
    }
  }

  // Resolve overdue deadlines before giving up a seat. The opponent may already have
  // forfeited. Timeout handlers already run as part of deadline resolution.
  // Returns the closing payload, or null when the match is already over.
  forfeit(leaverId: PlayerId): GameUpdatesPayload | null {
    if (this.engine.snapshot().status !== "running") {
      return null;
    }
    return this.end(this.engine.forfeit(leaverId));
  }

  // Ends the match without a winner after a server error. Always returns the closing payload: if
  // the engine can't end the match, a bare match_end stands in, and the engine's error comes back
  // for the caller to log.
  terminate(): { readonly payload: GameUpdatesPayload; readonly engineError?: unknown } {
    let updates: readonly [MatchEnd] = [
      { type: "match_end", result: { kind: "terminated", reason: "server_error" } },
    ];
    let engineError: unknown;
    try {
      if (this.engine.snapshot().status === "running") {
        updates = this.engine.terminate("server_error");
      }
    } catch (error) {
      engineError = error ?? new Error("the engine threw a nullish value");
    }
    const payload = this.end(updates);
    return engineError === undefined ? { payload } : { payload, engineError };
  }

  snapshot(now: number): GameSnapshotPayload {
    return gameSnapshotSchema.parse({
      matchId: this.id,
      roomId: this.roomId,
      snapshot: this.engine.snapshot(),
      turnRemainingMs: this.clock.remainingAt(now),
      turn: this.clock.turnNumber,
    } satisfies GameSnapshotPayload);
  }

  // The player dropped: freezes the clock and returns their away time left. With time left, the
  // match waits that long for them, then reports awayRanOut and stays paused until its owner
  // ends it. With none, nothing pauses. A prior deadline may have already ended the match.
  startAway(playerId: PlayerId, now: number): number | null {
    this.resolveDeadline(now);
    if (this.disposed || this.clock.turnNumber === null) {
      return null;
    }
    const remaining = this.clock.startAway(playerId, now);
    this.armTimer(now);
    if (remaining > 0) {
      // The bot waits too: its shots would be refused anyway
      this.bot?.pause();
    }
    return remaining;
  }

  // Check expiry before charging the minimum. An in-time return can spend the last of a
  // budget, but an expired budget ends the match without restoring anyone's seat.
  endAway(playerId: PlayerId, now: number): boolean {
    if (this.resolveDeadline(now) || this.disposed) {
      return false;
    }
    this.clock.endAway(playerId, now);
    this.armTimer(now);
    return true;
  }

  // game:player_disconnected for an away player, with the away time they have left at `now`
  awayAnnouncement(playerId: PlayerId, now: number): GamePlayerDisconnectedPayload {
    const remainingMs = this.clock.awayRemainingAt(playerId, now);
    if (remainingMs === null) {
      throw new Error(`${playerId} is not away`);
    }
    return gamePlayerDisconnectedSchema.parse({
      matchId: this.id,
      userId: playerId,
      remainingMs,
    } satisfies GamePlayerDisconnectedPayload);
  }

  // One game:player_disconnected for each player the match is waiting for
  awayAnnouncements(now: number): GamePlayerDisconnectedPayload[] {
    return this.clock.awayPlayers.map((playerId) => this.awayAnnouncement(playerId, now));
  }

  // game:player_reconnected for a player who took their seat back: the turn time left, or null
  // while the clock stays frozen for someone else
  reconnectedAnnouncement(playerId: PlayerId, now: number): GamePlayerReconnectedPayload {
    return gamePlayerReconnectedSchema.parse({
      matchId: this.id,
      userId: playerId,
      turnRemainingMs: this.clock.remainingAt(now),
    } satisfies GamePlayerReconnectedPayload);
  }

  // Clears every timer and disposes the bot; nothing this match does afterwards arms a new timer
  dispose(): void {
    this.disposed = true;
    this.finish();
  }

  // Moves the clock on after an engine batch and returns the validated game:updates payload:
  // stopped when the batch ends the match, otherwise restarted for the batch's last turn_start,
  // with the head start when the batch opens a round. The caller arms the turn timer. Every
  // batch of the engine either ends the match or starts a turn; one that does neither would
  // leave a running match without a clock, so it throws, and the owner ends the match.
  private advance(updates: readonly GameUpdate[], now: number, timedOut = false): GameUpdatesPayload {
    if (updates.at(-1)?.type === "match_end") {
      this.finish();
    } else {
      const turnStart = updates.findLast((u) => u.type === "turn_start");
      if (!turnStart) {
        throw new Error(`Match ${this.id}: a batch that doesn't end the match starts no turn`);
      }
      const roundStart = updates.some((u) => u.type === "round_start");
      this.clock.startTurn(turnStart.playerId, now, roundStart);
    }
    return gameUpdatesSchema.parse({
      matchId: this.id,
      updates,
      turnRemainingMs: this.clock.remainingAt(now),
      timedOut,
      turn: this.clock.turnNumber,
    } satisfies GameUpdatesPayload);
  }

  // Ends the match outside of a shot, a forfeit or a termination, and returns the closing
  // payload. Takes only a match_end, so no time is needed: an ended match has no turn and no
  // deadline, and waits for nobody.
  private end(updates: readonly [MatchEnd]): GameUpdatesPayload {
    this.finish();
    return gameUpdatesSchema.parse({
      matchId: this.id,
      updates,
      turnRemainingMs: null,
      timedOut: false,
      turn: null,
    } satisfies GameUpdatesPayload);
  }

  // Whatever ends the match, a shot, a forfeit or a termination, ends it here: the clock stops
  // for good, every timer is cleared and the bot is disposed
  private finish(): void {
    this.clock.stop();
    this.disarmTimer();
    this.bot?.dispose();
    this.bot = undefined;
  }

  private disarmTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private armTimer(now: number): void {
    this.disarmTimer();
    const next = this.clock.nextDeadline;
    if (next && !this.disposed) {
      this.timer = setTimeout(() => {
        const firedAt = nowMs();
        if (!this.resolveDeadline(firedAt)) {
          this.armTimer(firedAt); // the timer woke up before the deadline
        }
      }, next.at - now);
    }
  }

  // Socket handlers can run before an overdue timer. Consume the same deadline exactly once
  // in either case, before the owner can start a new turn or close the room.
  resolveDeadline(now: number): boolean {
    const next = this.clock.nextDeadline;
    if (!this.timer || !next || now < next.at) {
      return false;
    }
    this.disarmTimer();
    if (next.kind === "away") {
      this.events.awayRanOut(next.playerId);
    } else {
      const count = this.clock.timedOut(next.playerId);
      this.events.turnRanOut(next.playerId, count >= TIMEOUTS_TO_FORFEIT, now);
    }
    return true;
  }
}
