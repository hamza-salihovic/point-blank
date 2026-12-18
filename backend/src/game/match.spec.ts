import type { Shell, ShotTarget } from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedDealer } from "../../test/scripted-dealer";
import { Bot, BotSession } from "./ai";
import { GameEngine, type Roster } from "./engine";
import { Match, type MatchEvents } from "./match";
import type { MatchClockConfig } from "./match-clock";

// Real timers faked: times passed to Match follow vi's clock by hand
const config: MatchClockConfig = {
  turnMs: 1_000,
  roundHeadStartMs: 200,
  awayBudgetMs: 500,
  minAwayChargeMs: 0,
};
// The payload schemas take only UUIDs
const a = randomUUID();
const b = randomUUID();
const roster: Roster = [a, b];
const blanks: Shell[] = ["blank", "blank", "blank", "live"];
const sixLive: Shell[] = Array<Shell>(6).fill("live");

let now: number;
let events: { turnRanOut: ReturnType<typeof vi.fn>; awayRanOut: ReturnType<typeof vi.fn> };

function elapse(ms: number): void {
  now += ms;
  vi.advanceTimersByTime(ms);
}

// A match with a on turn, opened at `now`, and its opening batch
function opened(loadout: Shell[] = blanks, clock: MatchClockConfig = config) {
  const match = new Match(
    {
      id: randomUUID(),
      roomId: "room-1",
      roster,
      dealer: scriptedDealer([loadout], 0),
      clock,
    },
    events as MatchEvents,
  );
  return { match, opening: match.open(now) };
}

// A started match with a on turn, its opening batch applied at `now`
function started(loadout: Shell[] = blanks, clock: MatchClockConfig = config): Match {
  return opened(loadout, clock).match;
}

// A started match of a against the bot, its opening batch applied at `now`. The opening is not
// shown to the bot: a test that needs the bot to act shows it, as the owner would.
function botMatch(bot: BotSession, loadout: Shell[], starter: 0 | 1 = 0) {
  const match = new Match(
    {
      id: randomUUID(),
      roomId: "room-1",
      roster: [a, bot.botId],
      dealer: scriptedDealer([loadout], starter),
      clock: config,
      bot,
    },
    events as MatchEvents,
  );
  const opening = match.open(now);
  return { match, opening };
}

// The turn a client sees, from the snapshot it would get
function turnOf(match: Match): number | null {
  return match.snapshot(now).turn;
}

// A shot the player sends for the turn they see now
function ownShot(match: Match, playerId: string, target: ShotTarget) {
  return match.playerShot(playerId, target, turnOf(match) ?? 0, now);
}

beforeEach(() => {
  vi.useFakeTimers();
  now = 0;
  events = { turnRanOut: vi.fn(), awayRanOut: vi.fn() };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Match", () => {
  it("runs out the opening turn after turnMs plus the head start", () => {
    const match = started();

    expect(match.turnRemainingAt(now)).toBe(1_200);
    expect(vi.getTimerCount(), "one turn timer").toBe(1);
    elapse(1_199);
    expect(events.turnRanOut).not.toHaveBeenCalled();
    elapse(1);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, false, now);
  });

  it("the opening batch tells the first turn's time, head start included", () => {
    const { opening } = opened();

    expect(opening.turnRemainingMs).toBe(1_200);
    expect(opening.timedOut).toBe(false);
  });

  it("a second timeout in a row forfeits; an own shot in between resets the count", () => {
    const match = started();

    elapse(1_200);
    match.timeoutShot(a, now); // a blank, a keeps the turn
    elapse(1_000);
    expect(events.turnRanOut).toHaveBeenLastCalledWith(a, true, now);

    const fresh = started();
    events.turnRanOut.mockClear();
    elapse(1_200);
    fresh.timeoutShot(a, now);
    ownShot(fresh, a, "self"); // a's own shot
    elapse(1_000);
    expect(events.turnRanOut).toHaveBeenLastCalledWith(a, false, now);
  });

  it("a late shot cannot cancel a second timeout while the timer callback is pending", () => {
    const match = started();
    elapse(1_200);
    match.timeoutShot(a, now); // a blank, so a keeps the turn
    events.turnRanOut.mockClear();

    // The server clock has passed the deadline, but the event loop hasn't run the timer yet.
    now += 1_001;
    const late = match.playerShot(a, "opponent", 2, now);

    expect(late).toEqual({ ok: false, error: "turn_over" });
    expect(turnOf(match), "no second shot").toBe(2);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, true, now);
    vi.advanceTimersByTime(1_001);
    expect(events.turnRanOut, "the old timer was cancelled").toHaveBeenCalledOnce();
  });

  it("a disconnect at the deadline freezes the next turn after the timeout shot", () => {
    const match = started(sixLive);
    events.turnRanOut.mockImplementation((playerId, _forfeits, at) => match.timeoutShot(playerId, at));

    match.startAway(b, 1_200);
    match.endAway(b, 1_300);

    expect(match.snapshot(1_300)).toMatchObject({
      turn: 2,
      turnRemainingMs: 1_000,
      snapshot: { turnId: b, hp: { [a]: 2 } },
    });
  });

  it("re-arms the turn timer on every shot, so an old turn's timer never fires", () => {
    const match = started();

    elapse(900);
    const shot = ownShot(match, a, "self");
    expect(shot.ok && shot.payload.turnRemainingMs, "a fresh turn").toBe(1_000);
    elapse(900);
    expect(events.turnRanOut, "the opening turn's timer is gone").not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
  });

  it("a shot at the opponent starts their turn with turnMs, without the head start", () => {
    const match = started();
    elapse(900);

    const shot = ownShot(match, a, "opponent"); // a blank: b's turn

    expect(shot.ok && shot.payload.updates.at(-1)).toEqual({ type: "turn_start", playerId: b });
    expect(shot.ok && shot.payload.turnRemainingMs).toBe(1_000);
  });

  it("a new round's first turn gets the head start again", () => {
    const match = started(sixLive);
    for (const shooter of [a, b, a, b]) {
      elapse(100);
      ownShot(match, shooter, "opponent");
    }
    elapse(100);

    const roundEnd = ownShot(match, a, "opponent"); // a's third hit: b is out, round 2

    expect(roundEnd.ok && roundEnd.payload.updates.map((u) => u.type)).toContain("round_start");
    expect(roundEnd.ok && roundEnd.payload.turnRemainingMs, "turnMs plus the head start").toBe(1_200);
  });

  it("a refused shot leaves the turn's deadline where it was", () => {
    const match = started();
    elapse(900);

    const shot = ownShot(match, b, "self"); // not b's turn

    expect(shot).toEqual({ ok: false, error: "not_your_turn" });
    expect(vi.getTimerCount(), "the turn timer is armed again").toBe(1);
    elapse(299);
    expect(events.turnRanOut).not.toHaveBeenCalled();
    elapse(1);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, false, now);
  });

  it("a shot the engine throws on leaves the turn timer armed", () => {
    const match = started();
    vi.spyOn(GameEngine.prototype, "shoot").mockImplementation(() => {
      throw new Error("shoot boom");
    });

    expect(() => ownShot(match, a, "self")).toThrow("shoot boom");
    expect(vi.getTimerCount()).toBe(1);
  });

  it("refuses an engine batch that neither ends the match nor starts a turn", () => {
    const match = started();
    vi.spyOn(GameEngine.prototype, "shoot").mockReturnValueOnce({
      ok: true,
      updates: [{ type: "shot_outcome", shooterId: a, targetId: a, shell: "blank", targetHp: 3 }],
    });

    expect(() => ownShot(match, a, "self")).toThrow("starts no turn");
  });

  it("refuses a player's shot while anyone is away, before checking the turn", () => {
    const match = started();
    match.startAway(b, now);

    expect(match.playerShot(a, "self", 1, now)).toEqual({ ok: false, error: "match_paused" });
    expect(match.playerShot(a, "self", 99, now), "paused wins over a stale turn").toEqual({
      ok: false,
      error: "match_paused",
    });
    expect(turnOf(match), "nothing was fired").toBe(1);
  });

  it("refuses a player's shot that names a turn that is over", () => {
    const match = started();
    ownShot(match, a, "self"); // a blank: a keeps the turn, as turn 2

    expect(match.playerShot(a, "self", 1, now)).toEqual({ ok: false, error: "turn_over" });
    expect(turnOf(match), "nothing was fired").toBe(2);
    expect(vi.getTimerCount(), "turn 2's timer still runs").toBe(1);
  });

  it("refuses a shot at an ended match as the match being over, whatever turn it names", () => {
    const match = started();
    const turn = turnOf(match) ?? 0;
    match.forfeit(b);

    expect(match.playerShot(a, "self", turn, now)).toEqual({ ok: false, error: "match_over" });
  });

  it("a timeout shot always shoots the player at themselves", () => {
    const match = started();

    const shot = match.timeoutShot(a, now);

    expect(shot.ok && shot.payload.timedOut).toBe(true);
    expect(shot.ok && shot.payload.updates).toContainEqual(
      expect.objectContaining({ type: "shot_outcome", shooterId: a, targetId: a }),
    );
  });

  it("a won match leaves no timer behind", () => {
    const match = started(sixLive);

    let ended = false;
    for (let shots = 0; !ended && shots < 100; shots++) {
      const { snapshot } = match.snapshot(now);
      if (snapshot.status !== "running") {
        break;
      }
      const shot = ownShot(match, snapshot.turnId, "opponent");
      ended = shot.ok && shot.payload.updates.at(-1)?.type === "match_end";
    }

    expect(ended, "the match ended").toBe(true);
    expect(turnOf(match)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a match won by a shot disposes its bot at once, as every other ending does", () => {
    const bot = new BotSession(new Bot("hard"), { onShoot: vi.fn(), onError: vi.fn() });
    const dispose = vi.spyOn(bot, "dispose");
    const { match } = botMatch(bot, sixLive);

    for (let shots = 0; shots < 100; shots++) {
      const { snapshot } = match.snapshot(now);
      if (snapshot.status !== "running") {
        break;
      }
      if (snapshot.turnId === a) {
        ownShot(match, a, "opponent");
      } else {
        match.botShot("opponent", now);
      }
    }

    expect(match.snapshot(now).snapshot.status, "the match ended").toBe("ended");
    expect(dispose, "with the shot that ended the match").toHaveBeenCalledOnce();
    match.dispose();
    expect(dispose, "and only once").toHaveBeenCalledOnce();
  });

  it("after a return the bot plays on only when its owner resumes it, never while anyone is away", () => {
    const onShoot = vi.fn();
    const bot = new BotSession(new Bot("hard"), { onShoot, onError: vi.fn() }, () => 100);
    const { match, opening } = botMatch(bot, ["live", "blank"], 1); // the bot opens
    match.showBot(opening.updates);
    match.startAway(a, now);

    match.resumeBot();
    elapse(100);
    expect(onShoot, "waits while a is away").not.toHaveBeenCalled();

    match.endAway(a, now);
    elapse(100);
    expect(onShoot, "a's return alone doesn't wake it").not.toHaveBeenCalled();

    match.resumeBot();
    elapse(100);
    expect(onShoot).toHaveBeenCalledOnce();
  });

  it("a timeout shot that ends the match still says it timed out", () => {
    const match = started();
    vi.spyOn(GameEngine.prototype, "shoot").mockReturnValueOnce({
      ok: true,
      updates: [
        { type: "shot_outcome", shooterId: a, targetId: a, shell: "live", targetHp: 0 },
        { type: "round_end", winnerId: b },
        {
          type: "match_end",
          result: { kind: "completed", winnerId: b, roundWins: { [a]: 0, [b]: 2 } },
        },
      ],
    });

    const shot = match.timeoutShot(a, now);

    expect(shot.ok && shot.payload).toMatchObject({
      timedOut: true,
      turn: null,
      turnRemainingMs: null,
    });
  });

  it("a forfeited match leaves no timer behind", () => {
    const match = started();
    match.startAway(b, now);

    const payload = match.forfeit(a);

    expect(payload).toMatchObject({ turnRemainingMs: null, turn: null, timedOut: false });
    expect(match.forfeit(a), "already over").toBeNull();
    expect(vi.getTimerCount(), "b's away timer too, without dispose()").toBe(0);
    elapse(10_000);
    expect(events.awayRanOut).not.toHaveBeenCalled();
  });

  it("a terminated match leaves no timer behind", () => {
    const match = started();
    match.startAway(b, now);

    const { payload, engineError } = match.terminate();

    expect(engineError).toBeUndefined();
    expect(payload).toMatchObject({
      turnRemainingMs: null,
      turn: null,
      updates: [{ type: "match_end", result: { kind: "terminated", reason: "server_error" } }],
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("terminating a match that is already over still returns a closing payload", () => {
    const match = started();
    match.forfeit(a);

    const { payload, engineError } = match.terminate();

    expect(engineError).toBeUndefined();
    expect(payload.updates).toEqual([
      { type: "match_end", result: { kind: "terminated", reason: "server_error" } },
    ]);
  });

  it("opens only once", () => {
    const match = started();

    expect(() => match.open(now)).toThrow("already open");
    expect(vi.getTimerCount(), "still one turn timer").toBe(1);
  });

  it("while a player is away the turn clock is frozen and the match is paused", () => {
    const match = started();
    elapse(300);

    expect(match.startAway(b, now), "the whole budget").toBe(500);
    expect(match.playerShot(a, "self", 1, now), "paused").toEqual({
      ok: false,
      error: "match_paused",
    });
    expect(match.turnRemainingAt(now), "frozen").toBeNull();
    expect(match.awayAnnouncements(now + 100)).toEqual([
      { matchId: match.id, userId: b, remainingMs: 400 },
    ]);
    expect(vi.getTimerCount(), "only the away timer").toBe(1);
  });

  it("reports an away player whose budget runs out", () => {
    const match = started();
    match.startAway(b, now);

    elapse(500);

    expect(events.awayRanOut).toHaveBeenCalledExactlyOnceWith(b);
    expect(events.turnRanOut, "the frozen turn never ran out").not.toHaveBeenCalled();
  });

  it("the first player to disconnect forfeits when both away budgets expire together", () => {
    const match = started();
    events.awayRanOut.mockImplementation((playerId) => match.forfeit(playerId));
    match.startAway(b, now);
    match.startAway(a, now);

    elapse(config.awayBudgetMs);

    expect(events.awayRanOut).toHaveBeenCalledExactlyOnceWith(b);
    expect(match.snapshot(now).snapshot).toMatchObject({
      status: "ended",
      result: { kind: "forfeit", winnerId: a },
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    { returning: a, expected: "winner" },
    { returning: b, expected: "loser" },
  ])("the $expected returning after both budgets expired cannot reverse the result", ({ returning }) => {
    const match = started();
    // b has only 200 ms left. Despite dropping second, b runs out first.
    match.startAway(b, 0);
    match.endAway(b, 300);
    match.startAway(a, 400); // expires at 900
    match.startAway(b, 500); // expires at 700
    events.awayRanOut.mockImplementation((playerId) => match.forfeit(playerId));

    const resumed = match.endAway(returning, 901); // the timer callback is still pending

    expect(match.snapshot(901).snapshot).toMatchObject({
      status: "ended",
      result: { kind: "forfeit", winnerId: a },
    });
    expect(resumed, "cannot reseat either player").toBe(false);
    expect(vi.getTimerCount(), "no late second forfeit").toBe(0);
  });

  it("stays paused once an away budget runs out, until its owner ends the match", () => {
    const match = started();
    match.startAway(b, now);

    elapse(500);

    expect(match.awayAnnouncements(now), "still waiting, with no time left").toEqual([
      { matchId: match.id, userId: b, remainingMs: 0 },
    ]);
    expect(ownShot(match, a, "self")).toEqual({ ok: false, error: "match_paused" });
  });

  it("a drop with no away time left pauses nothing: the turn still runs out", () => {
    const match = started(blanks, { ...config, awayBudgetMs: 0 });

    expect(match.startAway(b, now), "no away time").toBe(0);

    elapse(config.turnMs + config.roundHeadStartMs);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, false, now);
  });

  it("every drop draws from what is left of one budget, so a drop/return loop runs out after it in all", () => {
    const match = started();
    for (const left of [500, 350, 200]) {
      expect(match.startAway(b, now)).toBe(left);
      elapse(150);
      match.endAway(b, now);
    }

    expect(match.startAway(b, now), "what three drops of 150 ms left").toBe(50);
    elapse(49);
    expect(events.awayRanOut).not.toHaveBeenCalled();
    elapse(1);
    expect(events.awayRanOut, "after 500 ms away in all").toHaveBeenCalledExactlyOnceWith(b);
  });

  it("quick drops each cost the minimum charge, so a fast drop/return loop runs out after three", () => {
    const match = started(blanks, { ...config, awayBudgetMs: 600, minAwayChargeMs: 200 });
    for (const left of [600, 400, 200]) {
      expect(match.startAway(b, now)).toBe(left);
      elapse(10);
      match.endAway(b, now);
    }

    expect(match.startAway(b, now), "nothing left").toBe(0);
    expect(match.turnRemainingAt(now), "the turn runs on: nobody to wait for").not.toBeNull();
  });

  it("a player who comes back resumes the turn with the time it had left", () => {
    const match = started();
    elapse(300);
    match.startAway(b, now);
    elapse(200);

    match.endAway(b, now);

    expect(match.awayAnnouncements(now), "nobody away").toEqual([]);
    expect(match.turnRemainingAt(now), "900 of the 1200 ms left").toBe(900);
    elapse(899);
    expect(events.turnRanOut).not.toHaveBeenCalled();
    elapse(1);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, false, now);
    expect(events.awayRanOut).not.toHaveBeenCalled();
  });

  it("a turn frozen past its old deadline doesn't run out while the player is away", () => {
    const match = started(blanks, { turnMs: 400, roundHeadStartMs: 0, awayBudgetMs: 1_000, minAwayChargeMs: 0 });
    elapse(150);
    match.startAway(b, now);

    elapse(300); // past the turn's deadline of 400 ms
    expect(events.turnRanOut, "frozen").not.toHaveBeenCalled();
    match.endAway(b, now);

    expect(match.turnRemainingAt(now), "the 250 ms it had left").toBe(250);
    elapse(249);
    expect(events.turnRanOut).not.toHaveBeenCalled();
    elapse(1);
    expect(events.turnRanOut).toHaveBeenCalledExactlyOnceWith(a, false, now);
  });

  it("announces a drop with exactly the away time the timer waits", () => {
    const match = started();
    elapse(300);

    const remaining = match.startAway(b, now);

    expect(match.awayAnnouncement(b, now)).toEqual({
      matchId: match.id,
      userId: b,
      remainingMs: remaining,
    });
  });

  it("refuses to announce a player who is not away", () => {
    const match = started();

    expect(() => match.awayAnnouncement(b, now)).toThrow("is not away");
  });

  it("a return while the other player is still away announces no turn time", () => {
    const match = started();
    match.startAway(a, now);
    match.startAway(b, now);

    match.endAway(b, now + 100);
    expect(match.reconnectedAnnouncement(b, now + 100)).toEqual({
      matchId: match.id,
      userId: b,
      turnRemainingMs: null,
    });

    match.endAway(a, now + 200);
    expect(
      match.reconnectedAnnouncement(a, now + 200).turnRemainingMs,
      "resumes with the frozen 1200 ms",
    ).toBe(1_200);
  });

  it("dispose clears every timer, and nothing arms one afterwards", () => {
    const match = started();
    match.startAway(b, now);

    match.dispose();
    expect(vi.getTimerCount()).toBe(0);

    match.endAway(b, now);
    match.startAway(a, now);
    expect(vi.getTimerCount(), "still none").toBe(0);
    elapse(10_000);
    expect(events.turnRanOut).not.toHaveBeenCalled();
    expect(events.awayRanOut).not.toHaveBeenCalled();
  });
});
