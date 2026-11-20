import type { GameErrorCode, GameState, Shell, ShotTarget } from "@pointblank/shared";

// The contract between the gateway (#19, #56) and the game engine (#18), settled in #55.
// One object per match: it keeps the match's hidden state (the shell order) to itself and only
// returns public state. The gateway drops it when the room closes, which ends the match.
export interface MatchEngine {
  // A started match: round 1 dealt, the coin's player on turn.
  // Rules that are omitted or undefined take their default (withDefaults)
  createMatch(playerIds: [string, string], rules?: Partial<MatchRules>): RunningMatch;
}

export interface RunningMatch {
  // The public state after the last call
  readonly state: GameState;
  // Throws GameRuleError when the shot isn't allowed: not the shooter's turn, round or match
  // over. The state that ends a round or the match names its winner.
  shoot(shooterId: string, target: ShotTarget): GameState;
  // Only after a round ended without a match winner: fresh HP, new loadout, round + 1,
  // and the loser of the last round shoots first. Any other call is a gateway bug, not a refusal.
  startNextRound(): GameState;
}

export const MATCH_ENGINE = Symbol("MATCH_ENGINE");

// Per match, so another mode (#47) can run on the same server with other rules
export interface MatchRules {
  startingHp: number;
  roundsToWin: number; // 2 for best of 3
  minShells: number; // per loadout; at least 2, to hold one live and one blank
  maxShells: number;
}

export const DEFAULT_MATCH_RULES: Readonly<MatchRules> = {
  startingHp: 3,
  roundsToWin: 2,
  minShells: 2,
  maxShells: 8,
};

// Field by field, so an explicit undefined also takes the default;
// `{ ...DEFAULT_MATCH_RULES, ...rules }` would keep it
export function withDefaults(rules: Partial<MatchRules> = {}): MatchRules {
  return {
    startingHp: rules.startingHp ?? DEFAULT_MATCH_RULES.startingHp,
    roundsToWin: rules.roundsToWin ?? DEFAULT_MATCH_RULES.roundsToWin,
    minShells: rules.minShells ?? DEFAULT_MATCH_RULES.minShells,
    maxShells: rules.maxShells ?? DEFAULT_MATCH_RULES.maxShells,
  };
}

// A move the rules don't allow. The gateway sends its code and message to the sender as
// game:error (#56); anything else the engine throws is a bug.
export class GameRuleError extends Error {
  constructor(
    readonly code: GameErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "GameRuleError";
  }
}

// All of a match's chance, so the rules stay deterministic and tests can script it.
// Implemented in #18; production draws from crypto.randomInt.
export interface Dealer {
  // A loadout in firing order, minShells to maxShells long, with at least one live and one blank
  dealLoadout(bounds: Pick<MatchRules, "minShells" | "maxShells">): Shell[];
  // Which seat shoots first in round 1
  flipCoin(): 0 | 1;
}
