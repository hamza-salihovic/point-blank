import type { GameState } from "@pointblank/shared";

// Proposed contract between the gateway (#19) and the game engine (#18), to agree with vpoka.
// The engine keeps the hidden shell order to itself and only returns public state.
export interface MatchEngine {
  createMatch(playerIds: [string, string]): GameState;
}

export const MATCH_ENGINE = Symbol("MATCH_ENGINE");
