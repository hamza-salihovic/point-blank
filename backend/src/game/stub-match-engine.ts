import type { GameState, Shell, ShotTarget } from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import {
  GameRuleError,
  withDefaults,
  type Dealer,
  type MatchEngine,
  type MatchRules,
  type RunningMatch,
} from "./match-engine";

// Placeholder until #18: the basic shot table, rounds and match winner, so a match can be
// played to the end through the gateway. The real engine replaces this in GameModule.

// The same loadout every time, the creator shooting first
export const fixedDealer: Dealer = {
  dealLoadout: () => ["live", "blank", "live", "blank"],
  flipCoin: () => 0,
};

export class StubMatchEngine implements MatchEngine {
  constructor(private readonly dealer: Dealer = fixedDealer) {}

  createMatch(playerIds: [string, string], rules?: Partial<MatchRules>): RunningMatch {
    return new StubMatch(playerIds, withDefaults(rules), this.dealer);
  }
}

class StubMatch implements RunningMatch {
  state: GameState;
  private magazine: Shell[]; // in firing order; never leaves the engine

  constructor(
    playerIds: [string, string],
    private readonly rules: MatchRules,
    private readonly dealer: Dealer,
  ) {
    this.magazine = dealer.dealLoadout(rules);
    this.state = {
      matchId: randomUUID(),
      players: [
        { userId: playerIds[0], hp: rules.startingHp, roundWins: 0 },
        { userId: playerIds[1], hp: rules.startingHp, roundWins: 0 },
      ],
      ...counts(this.magazine),
      newLoadout: true,
      currentTurnUserId: playerIds[dealer.flipCoin()],
      lastAction: null,
      round: 1,
      roundsToWin: rules.roundsToWin,
      roundWinnerUserId: null,
      matchWinnerUserId: null,
    };
  }

  shoot(shooterId: string, target: ShotTarget): GameState {
    const { state } = this;
    if (state.matchWinnerUserId) {
      throw new GameRuleError("MATCH_ENDED", "The match is over");
    }
    if (state.roundWinnerUserId) {
      throw new GameRuleError("ROUND_ENDED", "The round is over");
    }
    if (state.currentTurnUserId !== shooterId) {
      throw new GameRuleError("NOT_YOUR_TURN", "Not your turn");
    }

    const shell = this.magazine.shift()!;
    const shooter = state.players.find((p) => p.userId === shooterId)!;
    const opponent = state.players.find((p) => p.userId !== shooterId)!;
    const hit = target === "self" ? shooter : opponent;
    const players = state.players.map((p) =>
      p === hit && shell === "live" ? { ...p, hp: p.hp - 1 } : { ...p },
    ) as GameState["players"];

    const keepsTurn = shell === "blank" && target === "self";
    const next: GameState = {
      ...state,
      players,
      currentTurnUserId: keepsTurn ? shooter.userId : opponent.userId,
      lastAction: { shooterUserId: shooterId, target, shell },
      newLoadout: false,
    };

    const loser = players.find((p) => p.hp === 0);
    if (loser) {
      const winner = players.find((p) => p !== loser)!;
      winner.roundWins += 1;
      next.roundWinnerUserId = winner.userId;
      if (winner.roundWins >= this.rules.roundsToWin) {
        next.matchWinnerUserId = winner.userId;
      }
    } else if (this.magazine.length === 0) {
      this.magazine = this.dealer.dealLoadout(this.rules);
      next.newLoadout = true;
    }

    this.state = { ...next, ...counts(this.magazine) };
    return this.state;
  }

  startNextRound(): GameState {
    const { state } = this;
    if (!state.roundWinnerUserId || state.matchWinnerUserId) {
      throw new Error("No round to start");
    }

    this.magazine = this.dealer.dealLoadout(this.rules);
    const loser = state.players.find((p) => p.userId !== state.roundWinnerUserId)!;
    this.state = {
      ...state,
      players: state.players.map((p) => ({ ...p, hp: this.rules.startingHp })) as GameState["players"],
      ...counts(this.magazine),
      newLoadout: true,
      currentTurnUserId: loser.userId,
      lastAction: null,
      round: state.round + 1,
      roundWinnerUserId: null,
    };
    return this.state;
  }
}

function counts(magazine: Shell[]) {
  const liveCount = magazine.filter((s) => s === "live").length;
  return {
    totalShells: magazine.length,
    liveCount,
    blankCount: magazine.length - liveCount,
  };
}
