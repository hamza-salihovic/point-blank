import { Injectable } from "@nestjs/common";
import type { GameState } from "@pointblank/shared";
import { randomUUID } from "node:crypto";
import type { MatchEngine } from "./match-engine";

// Placeholder until #18: fixed HP and loadout, first player starts.
@Injectable()
export class StubMatchEngine implements MatchEngine {
  createMatch(playerIds: [string, string]): GameState {
    return {
      matchId: randomUUID(),
      players: [
        { userId: playerIds[0], hp: 3 },
        { userId: playerIds[1], hp: 3 },
      ],
      totalShells: 4,
      liveCount: 2,
      blankCount: 2,
      currentTurnUserId: playerIds[0],
      lastAction: null,
      roundWinnerUserId: null,
    };
  }
}
