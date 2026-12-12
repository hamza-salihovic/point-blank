import type { GameErrorPayload, GameUpdatesPayload, ShotTarget } from "@pointblank/shared";
import type { TestPlayer } from "./socket-client";

// Return the last numeric turn seen in game:updates or game:snapshot. Tests that send
// a stale shot after match_end need a valid turn even though the client clears it.
export function lastTurn(player: TestPlayer): number | undefined {
  for (let i = player.received.length - 1; i >= 0; i--) {
    const { event, payload } = player.received[i];
    const turn = (payload as { turn?: number | null } | undefined)?.turn;
    if ((event === "game:updates" || event === "game:snapshot") && typeof turn === "number") {
      return turn;
    }
  }
  return undefined;
}

// Shoot on the last turn the player saw and wait for the next batch.
export function shoot(player: TestPlayer, matchId: string, target: ShotTarget) {
  const turn = lastTurn(player);
  return player.send<GameUpdatesPayload>("game:shoot", { matchId, target, turn }, "game:updates");
}

// Keep an explicit turn so tests can send a stale or invalid one.
export function shotRefused(player: TestPlayer, payload: object) {
  const withTurn = "turn" in payload ? payload : { ...payload, turn: lastTurn(player) };
  return player.send<GameErrorPayload>("game:shoot", withTurn, "game:error");
}
