import { describe, expect, it } from "vitest";
import { DEFAULT_MATCH_CLOCK, MatchClock, type MatchClockConfig } from "./match-clock";

// Pure state with explicit times: no timers, no Date.now()
const config: MatchClockConfig = {
  turnMs: 45_000,
  roundHeadStartMs: 5_000,
  awayBudgetMs: 30_000,
  minAwayChargeMs: 0,
};

function clock(): MatchClock {
  return new MatchClock(config, ["a", "b"]);
}

describe("MatchClock", () => {
  it("uses the production turn and away budget defaults", () => {
    expect(DEFAULT_MATCH_CLOCK).toEqual({
      turnMs: 45_000,
      roundHeadStartMs: 5_000,
      awayBudgetMs: 30_000,
      minAwayChargeMs: 2_000,
    });
  });

  it("starts a turn at now + turnMs", () => {
    const c = clock();
    c.startTurn("a", 1_000, false);
    expect(c.nextDeadline).toEqual({ kind: "turn", playerId: "a", at: 46_000 });
  });

  it("adds the head start to a round's first turn", () => {
    const c = clock();
    c.startTurn("a", 1_000, true);
    expect(c.deadline).toBe(51_000);
  });

  it("freezes while a player is away and resumes with the time left", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 10_000);
    expect(c.deadline, "frozen").toBeNull();
    c.endAway("b", 25_000);
    expect(c.deadline, "35 s left, from the return").toBe(60_000);
  });

  it("stays frozen until the last away player is back", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("a", 10_000);
    c.startAway("b", 12_000);
    c.endAway("a", 20_000);
    expect(c.deadline, "b still away").toBeNull();
    c.endAway("b", 30_000);
    expect(c.deadline).toBe(30_000 + 35_000);
  });

  it("equal away deadlines are decided in drop order until the first player returns", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 100);
    c.startAway("a", 100);
    expect(c.nextDeadline).toEqual({ kind: "away", playerId: "b", at: 30_100 });

    c.endAway("b", 200);
    expect(c.nextDeadline).toEqual({ kind: "away", playerId: "a", at: 30_100 });
  });

  it("draws every drop from one budget", () => {
    const c = clock();
    expect(c.startAway("a", 0), "first drop").toBe(30_000);
    c.endAway("a", 10_000);
    expect(c.startAway("a", 50_000), "second drop").toBe(20_000);
  });

  it("budget floors at 0", () => {
    const c = clock();
    c.startAway("a", 0);
    c.endAway("a", 40_000);
    expect(c.startAway("a", 41_000)).toBe(0);
  });

  it("remaining turn time floors at 0", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 50_000);
    c.endAway("b", 60_000);
    expect(c.deadline).toBe(60_000);
  });

  it("counts timeouts per player and resets on the player's own shot only", () => {
    const c = clock();
    expect(c.timedOut("a")).toBe(1);
    c.resetTimeouts("b");
    c.startTurn("a", 0, true); // a new round
    expect(c.timedOut("a"), "the opponent's shot and a new round don't reset it").toBe(2);
    c.resetTimeouts("a");
    expect(c.timedOut("a"), "a's own shot does").toBe(1);
  });

  it("numbers turns, counting a turn the same player keeps, and not counting a freeze", () => {
    const c = clock();
    expect(c.turnNumber, "before the first turn").toBeNull();
    c.startTurn("a", 0, true);
    expect(c.turnNumber).toBe(1);
    c.startTurn("a", 1_000, false); // a blank at self: same player, new turn
    expect(c.turnNumber).toBe(2);
    c.startAway("b", 2_000);
    c.endAway("b", 3_000);
    expect(c.turnNumber, "a freeze is not a new turn").toBe(2);
    c.stop();
    expect(c.turnNumber, "stopped").toBeNull();
  });

  it("tells the turn time left at a given moment, floored at 0, and null while frozen", () => {
    const c = clock();
    expect(c.remainingAt(0), "no turn yet").toBeNull();
    c.startTurn("a", 1_000, false);
    expect(c.remainingAt(1_000)).toBe(45_000);
    expect(c.remainingAt(31_000)).toBe(15_000);
    expect(c.remainingAt(99_000), "past the deadline").toBe(0);
    c.startAway("b", 31_000);
    expect(c.remainingAt(32_000), "frozen").toBeNull();
  });

  it("a turn that starts while someone is away waits, frozen, with its full length", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 1_000);
    c.startTurn("b", 2_000, true);
    expect(c.deadline, "frozen").toBeNull();
    c.endAway("b", 5_000);
    expect(c.deadline, "the full turn and head start, from the return").toBe(5_000 + 50_000);
  });

  it("a second away while already away changes nothing and tells the budget left then", () => {
    const c = clock();
    c.startAway("a", 0);
    expect(c.startAway("a", 10_000), "budget left at 10 s").toBe(20_000);
    expect(c.awayRemainingAt("a", 10_000), "the drop still counts from 0").toBe(20_000);
    c.endAway("a", 25_000);
    expect(c.startAway("a", 30_000), "charged from the first drop").toBe(5_000);
  });

  it("a clock that went backwards charges nothing", () => {
    const c = clock();
    c.startAway("a", 10_000);
    c.endAway("a", 5_000);
    expect(c.startAway("a", 6_000)).toBe(30_000);
  });

  it("charges every drop at least minAwayChargeMs", () => {
    const c = new MatchClock({ ...config, minAwayChargeMs: 2_000 }, ["a", "b"]);
    c.startAway("a", 0);
    c.endAway("a", 100);
    expect(c.startAway("a", 200), "a 100 ms blip costs 2 s").toBe(28_000);
    c.endAway("a", 5_200);
    expect(c.startAway("a", 6_000), "a longer drop costs what it took").toBe(23_000);
  });

  it("a drop with no away time left freezes nothing: the player is out, not away", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 0);
    c.endAway("b", 40_000);

    expect(c.startAway("b", 41_000), "the whole budget is spent").toBe(0);
    expect(c.awayRemainingAt("b", 41_000), "not away").toBeNull();
    expect(c.deadline, "the turn runs on: 45 s from the return at 40 s").toBe(85_000);
  });

  it("stop forgets who is away: an ended match waits for nobody", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.startAway("b", 1_000);

    c.stop();

    expect(c.awayRemainingAt("b", 2_000)).toBeNull();
  });

  it("stop clears the deadline", () => {
    const c = clock();
    c.startTurn("a", 0, false);
    c.stop();
    expect(c.deadline).toBeNull();
    expect(c.nextDeadline).toBeNull();
  });

  it("tells the away time left while away, floored at 0, and null otherwise", () => {
    const c = clock();
    expect(c.awayRemainingAt("a", 0), "not away").toBeNull();
    c.startAway("a", 1_000);
    expect(c.awayRemainingAt("a", 1_000)).toBe(30_000);
    expect(c.awayRemainingAt("a", 11_000)).toBe(20_000);
    expect(c.awayRemainingAt("a", 500), "a clock that went backwards refunds nothing").toBe(30_000);
    expect(c.awayRemainingAt("a", 99_000), "spent").toBe(0);
    c.endAway("a", 11_000);
    expect(c.awayRemainingAt("a", 11_000), "back").toBeNull();
  });
});
