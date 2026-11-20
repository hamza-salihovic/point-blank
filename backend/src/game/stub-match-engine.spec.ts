import type { GameErrorCode, Shell } from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scriptedDealer } from "../../test/scripted-dealer";
import { GameRuleError, type RunningMatch } from "./match-engine";
import { StubMatchEngine } from "./stub-match-engine";

const live: Shell = "live";
const blank: Shell = "blank";

let A: string;
let B: string;

beforeEach(() => {
  A = randomUUID();
  B = randomUUID();
});

// A match whose loadouts come from the script; A shoots first
function start(...loadouts: Shell[][]): RunningMatch {
  return new StubMatchEngine(scriptedDealer(loadouts)).createMatch([A, B]);
}

// Five live shells at the opponent, alternating from A: B reaches 0 HP first
function winRoundForA(match: RunningMatch) {
  for (const shooter of [A, B, A, B]) {
    match.shoot(shooter, "opponent");
  }
  return match.shoot(A, "opponent");
}

// The code of the GameRuleError that `act` throws
function refusal(act: () => unknown): GameErrorCode | undefined {
  try {
    act();
  } catch (error) {
    if (error instanceof GameRuleError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

describe("StubMatchEngine", () => {
  it("starts with the dealt loadout's counts and the coin's player first", () => {
    const engine = new StubMatchEngine(scriptedDealer([[live, blank, blank]], 1));

    const { state } = engine.createMatch([A, B]);

    expect(state).toMatchObject({
      totalShells: 3,
      liveCount: 1,
      blankCount: 2,
      newLoadout: true,
      currentTurnUserId: B,
      round: 1,
      roundsToWin: 2,
    });
    expect(state.players.map((p) => p.hp)).toEqual([3, 3]);
  });

  it("plays by the given rules, and omitted or undefined ones take the default", () => {
    const dealLoadout = vi.fn(() => [live, blank]);
    const engine = new StubMatchEngine({ dealLoadout, flipCoin: () => 0 });

    const { state } = engine.createMatch([A, B], {
      startingHp: 5,
      roundsToWin: undefined,
      maxShells: 4,
    });

    expect(state.players.map((p) => p.hp)).toEqual([5, 5]);
    expect(state.roundsToWin).toBe(2);
    expect(dealLoadout).toHaveBeenCalledWith(
      expect.objectContaining({ minShells: 2, maxShells: 4 }),
    );
  });

  it("gives every match its own id and state", () => {
    const engine = new StubMatchEngine(scriptedDealer([[live, blank]]));
    const first = engine.createMatch([A, B]);
    const second = engine.createMatch([A, B]);

    first.shoot(A, "opponent");

    expect(second.state.matchId).not.toBe(first.state.matchId);
    expect(second.state.players.map((p) => p.hp)).toEqual([3, 3]);
    expect(second.shoot(A, "opponent").lastAction?.shell).toBe("live");
  });

  it("a blank at yourself keeps the turn", () => {
    const match = start([blank, live]);

    const state = match.shoot(A, "self");

    expect(state.currentTurnUserId).toBe(A);
    expect(state.players.map((p) => p.hp)).toEqual([3, 3]);
    expect(state.lastAction).toEqual({ shooterUserId: A, target: "self", shell: "blank" });
    expect(state).toMatchObject({ totalShells: 1, liveCount: 1, blankCount: 0, newLoadout: false });
    expect(match.state).toBe(state);
  });

  it("a blank at the opponent passes the turn", () => {
    const match = start([blank, live]);

    const state = match.shoot(A, "opponent");

    expect(state.currentTurnUserId).toBe(B);
    expect(state.players.map((p) => p.hp)).toEqual([3, 3]);
  });

  it("a live shell at the opponent deals 1 and passes the turn", () => {
    const match = start([live, blank]);

    const state = match.shoot(A, "opponent");

    expect(state.players.map((p) => p.hp)).toEqual([3, 2]);
    expect(state.currentTurnUserId).toBe(B);
  });

  it("a live shell at yourself deals 1 and passes the turn", () => {
    const match = start([live, blank]);

    const state = match.shoot(A, "self");

    expect(state.players.map((p) => p.hp)).toEqual([2, 3]);
    expect(state.currentTurnUserId).toBe(B);
  });

  it("reloads an empty magazine and keeps the turn as the last shot left it", () => {
    const match = start([blank], [live, live]);

    const state = match.shoot(A, "self");

    expect(state).toMatchObject({
      newLoadout: true,
      totalShells: 2,
      liveCount: 2,
      blankCount: 0,
      currentTurnUserId: A,
    });
    expect(state.lastAction?.shell).toBe("blank");
  });

  it("ends the round when a player reaches 0 HP", () => {
    const match = start(Array<Shell>(6).fill(live));

    const state = winRoundForA(match);

    expect(state.players.map((p) => p.hp)).toEqual([1, 0]);
    expect(state.roundWinnerUserId).toBe(A);
    expect(state.players.map((p) => p.roundWins)).toEqual([1, 0]);
    expect(state.matchWinnerUserId).toBeNull();
  });

  it("starts the next round with full HP, a new loadout, and the loser first", () => {
    const match = start(Array<Shell>(6).fill(live), [blank, live]);
    winRoundForA(match);

    const state = match.startNextRound();

    expect(state).toMatchObject({
      round: 2,
      currentTurnUserId: B,
      roundWinnerUserId: null,
      matchWinnerUserId: null,
      lastAction: null,
      newLoadout: true,
      totalShells: 2,
      liveCount: 1,
    });
    expect(state.players.map((p) => p.hp)).toEqual([3, 3]);
    expect(state.players.map((p) => p.roundWins)).toEqual([1, 0]);
  });

  it("ends the match when a player wins 2 rounds", () => {
    const match = start(Array<Shell>(6).fill(live), [live, live, live]);
    winRoundForA(match);
    match.startNextRound();

    match.shoot(B, "self");
    match.shoot(A, "opponent");
    const state = match.shoot(B, "self");

    expect(state.roundWinnerUserId).toBe(A);
    expect(state.matchWinnerUserId).toBe(A);
    expect(state.players.map((p) => p.roundWins)).toEqual([2, 0]);
  });

  describe("refuses", () => {
    it("a shot out of turn, and changes nothing", () => {
      const match = start([live, blank]);

      expect(refusal(() => match.shoot(B, "opponent"))).toBe("NOT_YOUR_TURN");
      // A's shot still gets the first shell
      expect(match.shoot(A, "opponent").lastAction?.shell).toBe("live");
    });

    it("any shot once the round is over", () => {
      const match = start(Array<Shell>(6).fill(live));
      winRoundForA(match);

      expect(refusal(() => match.shoot(B, "self"))).toBe("ROUND_ENDED");
    });

    it("any shot once the match is over", () => {
      const match = start(Array<Shell>(6).fill(live), [live, live, live]);
      winRoundForA(match);
      match.startNextRound();
      match.shoot(B, "self");
      match.shoot(A, "opponent");
      match.shoot(B, "self");

      expect(refusal(() => match.shoot(A, "self"))).toBe("MATCH_ENDED");
    });
  });

  // Only the gateway calls startNextRound, so a wrong call is its bug, not a player's move
  it.each([
    ["while a round is running", () => start([live])],
    [
      "after the match is over",
      () => {
        const match = start(Array<Shell>(6).fill(live), [live, live, live]);
        winRoundForA(match);
        match.startNextRound();
        for (const [shooter, target] of [[B, "self"], [A, "opponent"], [B, "self"]] as const) {
          match.shoot(shooter, target);
        }
        return match;
      },
    ],
  ])("throws a plain error when told to start a round %s", (_case, setUp) => {
    const match = setUp();

    expect(() => match.startNextRound()).toThrow("No round to start");
    expect(() => match.startNextRound()).not.toThrow(GameRuleError);
  });
});
