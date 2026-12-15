import type { INestApplication } from "@nestjs/common";
import type { GameUpdatesPayload } from "@pointblank/shared";
import { expect, vi } from "vitest";
import {
  GAME_EVENTS,
  type GameEventMap,
  type GameEventName,
  type GameEvents,
  type MatchEndedEvent,
  type MatchStartedEvent,
  type MatchUpdatesEvent,
} from "../src/game/events";
import { settle, type TestPlayer } from "./socket-client";

export type RecordedGameEvent = {
  [K in GameEventName]: { readonly kind: K; readonly event: GameEventMap[K] };
}[GameEventName];

// Records every game event an app publishes, in order, as a backend consumer would hear them
export class GameEventLog {
  readonly events: RecordedGameEvent[] = [];
  readonly stop: () => void;

  constructor(source: GameEvents) {
    this.stop = source.subscribe({
      matchStarted: (event) => void this.events.push({ kind: "matchStarted", event }),
      matchUpdates: (event) => void this.events.push({ kind: "matchUpdates", event }),
      matchEnded: (event) => void this.events.push({ kind: "matchEnded", event }),
    });
  }

  // Subscribes through GAME_EVENTS, the token other modules inject
  static of(app: INestApplication): GameEventLog {
    return new GameEventLog(app.get<GameEvents>(GAME_EVENTS));
  }

  forMatch(matchId: string): RecordedGameEvent[] {
    return this.events.filter(({ event }) => event.match.matchId === matchId);
  }

  kinds(matchId: string): GameEventName[] {
    return this.forMatch(matchId).map(({ kind }) => kind);
  }
}

export type MatchLifecycle = {
  started: MatchStartedEvent;
  batches: MatchUpdatesEvent[];
  ended: MatchEndedEvent;
};

// Waits for the match's matchEnded, then checks that its events are well formed: matchStarted,
// its batches, exactly one matchEnded and nothing after, all about the same match. The last batch
// ends the match with the result matchEnded repeats.
export async function expectLifecycle(log: GameEventLog, matchId: string): Promise<MatchLifecycle> {
  await vi.waitFor(() => expect(log.kinds(matchId)).toContain("matchEnded"), { timeout: 2000 });
  await settle(20);
  const events = log.forMatch(matchId);
  expect(events.map(({ kind }) => kind), "matchStarted, its batches, one matchEnded").toEqual([
    "matchStarted",
    ...Array<GameEventName>(Math.max(1, events.length - 2)).fill("matchUpdates"),
    "matchEnded",
  ]);

  const started = events[0].event as MatchStartedEvent;
  const batches = events.slice(1, -1).map(({ event }) => event as MatchUpdatesEvent);
  const ended = events[events.length - 1].event as MatchEndedEvent;
  for (const { event } of events) {
    expect(event.match).toEqual(started.match);
  }
  expect(started.match.startedAt).toBeInstanceOf(Date);
  expect(batches[0].at, "the opening batch is the start").toEqual(started.match.startedAt);
  expect(batches.at(-1)?.updates.at(-1), "the last batch ends the match").toEqual({
    type: "match_end",
    result: ended.result,
  });
  expect(ended.endedAt.getTime()).toBeGreaterThanOrEqual(started.match.startedAt.getTime());
  expect(ended.durationMs).toBeGreaterThanOrEqual(0);
  return { started, batches, ended };
}

// What a batch says beyond its match: matchUpdates and game:updates must agree on all of it
type BatchContent = Pick<GameUpdatesPayload, "updates" | "turn" | "timedOut">;

export function publishedBatches(batches: readonly MatchUpdatesEvent[]): BatchContent[] {
  return batches.map(({ updates, turn, timedOut }) => ({ updates, turn, timedOut }));
}

// The game:updates batches `player` received for the match
export function receivedBatches(player: TestPlayer, matchId: string): BatchContent[] {
  return player.received
    .filter(({ event }) => event === "game:updates")
    .map(({ payload }) => payload as GameUpdatesPayload)
    .filter((payload) => payload.matchId === matchId)
    .map(({ updates, turn, timedOut }) => ({ updates, turn, timedOut }));
}
