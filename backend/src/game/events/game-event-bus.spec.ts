import { Logger } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { GameEventBus } from "./game-event-bus";
import type {
  GameEventListener,
  MatchEndedEvent,
  MatchInfo,
  MatchStartedEvent,
  MatchUpdatesEvent,
} from "./game-events";

const match: MatchInfo = {
  matchId: "match-1",
  roomId: "room-1",
  players: ["00000000-0000-4000-8000-000000000001", "bot:normal"],
  startedAt: new Date(0),
};
const started: MatchStartedEvent = { match, seed: 42 };
const updates: MatchUpdatesEvent = {
  match,
  updates: [{ type: "turn_start", playerId: match.players[0] }],
  turn: 1,
  timedOut: false,
  at: new Date(0),
};
const ended: MatchEndedEvent = {
  match,
  result: { kind: "terminated", reason: "server_error" },
  endedAt: new Date(1),
  durationMs: 1,
};

let bus: GameEventBus;
let errors: MockInstance<Logger["error"]>;

beforeEach(() => {
  bus = new GameEventBus();
  errors = vi.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, "debug").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("subscribe", () => {
  it("calls only the handler for the event published", () => {
    const listener = { matchStarted: vi.fn(), matchEnded: vi.fn() };
    bus.subscribe(listener);

    bus.publish("matchStarted", started);
    bus.publish("matchUpdates", updates);

    expect(listener.matchStarted).toHaveBeenCalledExactlyOnceWith(started);
    expect(listener.matchEnded).not.toHaveBeenCalled();
  });

  it("publishes nothing for an empty publishAll", () => {
    const listener = { matchStarted: vi.fn(), matchUpdates: vi.fn(), matchEnded: vi.fn() };
    bus.subscribe(listener);

    bus.publishAll([]);

    expect(Object.values(listener).every((handler) => handler.mock.calls.length === 0)).toBe(true);
  });

  it("calls listeners in subscription order", () => {
    const calls: string[] = [];
    bus.subscribe({ matchStarted: () => void calls.push("first") });
    bus.subscribe({ matchStarted: () => void calls.push("second") });

    bus.publish("matchStarted", started);

    expect(calls).toEqual(["first", "second"]);
  });

  it("unsubscribes, and a second unsubscribe changes nothing", () => {
    const gone = { matchStarted: vi.fn() };
    const kept = { matchStarted: vi.fn() };
    const unsubscribe = bus.subscribe(gone);
    bus.subscribe(kept);

    unsubscribe();
    unsubscribe();
    bus.publish("matchStarted", started);

    expect(gone.matchStarted).not.toHaveBeenCalled();
    expect(kept.matchStarted).toHaveBeenCalledOnce();
  });

  it("treats the same listener subscribed twice as two subscriptions", () => {
    const listener = { matchStarted: vi.fn() };
    const unsubscribeFirst = bus.subscribe(listener);
    const unsubscribeSecond = bus.subscribe(listener);

    bus.publish("matchStarted", started);
    expect(listener.matchStarted).toHaveBeenCalledTimes(2);

    unsubscribeFirst();
    unsubscribeFirst();
    bus.publish("matchStarted", started);
    expect(listener.matchStarted, "the second subscription still holds").toHaveBeenCalledTimes(3);

    unsubscribeSecond();
    bus.publish("matchStarted", started);
    expect(listener.matchStarted).toHaveBeenCalledTimes(3);
  });

  it("calls a class that subscribed itself with itself as `this`", () => {
    class Recorder implements GameEventListener {
      readonly seen: string[] = [];

      matchStarted(event: MatchStartedEvent): void {
        this.seen.push(event.match.matchId);
      }
    }
    const recorder = new Recorder();
    bus.subscribe(recorder);

    bus.publish("matchStarted", started);

    expect(errors).not.toHaveBeenCalled();
    expect(recorder.seen).toEqual(["match-1"]);
  });
});

describe("subscriptions changing during an event", () => {
  it("a listener unsubscribed by an earlier one misses the rest of that event", () => {
    const later = { matchStarted: vi.fn(), matchEnded: vi.fn() };
    let unsubscribeLater = () => {};
    bus.subscribe({ matchStarted: () => unsubscribeLater() });
    unsubscribeLater = bus.subscribe(later);

    bus.publish("matchStarted", started);
    bus.publish("matchEnded", ended);

    expect(later.matchStarted).not.toHaveBeenCalled();
    expect(later.matchEnded).not.toHaveBeenCalled();
  });

  it("a listener subscribed during an event first hears the next one", () => {
    const added = { matchStarted: vi.fn(), matchUpdates: vi.fn() };
    bus.subscribe({ matchStarted: () => void bus.subscribe(added) });

    bus.publish("matchStarted", started);
    bus.publish("matchUpdates", updates);

    expect(added.matchStarted).not.toHaveBeenCalled();
    expect(added.matchUpdates).toHaveBeenCalledExactlyOnceWith(updates);
  });

  it("a listener may unsubscribe itself while handling an event", () => {
    const after = { matchStarted: vi.fn() };
    const self = {
      unsubscribe: () => {},
      matchStarted: vi.fn(() => self.unsubscribe()),
    };
    self.unsubscribe = bus.subscribe(self);
    bus.subscribe(after);

    bus.publish("matchStarted", started);
    bus.publish("matchStarted", started);

    expect(self.matchStarted).toHaveBeenCalledOnce();
    expect(after.matchStarted, "the listener after it is not skipped").toHaveBeenCalledTimes(2);
  });
});

describe("failing listeners", () => {
  it("a listener that throws is logged, and neither the publisher nor later listeners notice", () => {
    const later = { matchStarted: vi.fn() };
    bus.subscribe({
      matchStarted: () => {
        throw new Error("listener boom");
      },
    });
    bus.subscribe(later);

    expect(() => bus.publish("matchStarted", started)).not.toThrow();

    expect(later.matchStarted).toHaveBeenCalledExactlyOnceWith(started);
    expect(errors).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("matchStarted"),
      expect.objectContaining({ message: "listener boom" }),
    );
  });

  it("a listener that rejects is logged, with no unhandled rejection", async () => {
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    try {
      const later = { matchEnded: vi.fn() };
      bus.subscribe({ matchEnded: async () => Promise.reject(new Error("async boom")) });
      bus.subscribe(later);

      expect(() => bus.publish("matchEnded", ended)).not.toThrow();
      expect(later.matchEnded, "an async listener does not hold up the next one").toHaveBeenCalledOnce();

      await vi.waitFor(() =>
        expect(errors).toHaveBeenCalledExactlyOnceWith(
          expect.stringContaining("matchEnded"),
          expect.objectContaining({ message: "async boom" }),
        ),
      );
      await new Promise((resolve) => setImmediate(resolve));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", unhandled);
    }
  });

  it("logs a rejected thenable that is not a Promise", async () => {
    const thenable: PromiseLike<void> = {
      then: (_onFulfilled, onRejected) => {
        onRejected?.(new Error("thenable boom"));
        return thenable as PromiseLike<never>;
      },
    };
    bus.subscribe({ matchStarted: () => thenable as Promise<void> });

    bus.publish("matchStarted", started);

    await vi.waitFor(() =>
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining("matchStarted"),
        expect.objectContaining({ message: "thenable boom" }),
      ),
    );
  });

  it("an async listener that resolves logs nothing", async () => {
    bus.subscribe({ matchUpdates: async () => undefined });

    bus.publish("matchUpdates", updates);
    await new Promise((resolve) => setImmediate(resolve));

    expect(errors).not.toHaveBeenCalled();
  });
});

describe("events published from a listener", () => {
  // Each listener writes down every event it hears, by name
  function recordInto(log: string[], name: string): GameEventListener {
    return {
      matchStarted: () => void log.push(`${name}:matchStarted`),
      matchUpdates: () => void log.push(`${name}:matchUpdates`),
      matchEnded: () => void log.push(`${name}:matchEnded`),
    };
  }

  it("wait until every listener has the current event", () => {
    const log: string[] = [];
    bus.subscribe({ matchStarted: () => bus.publish("matchEnded", ended) });
    bus.subscribe(recordInto(log, "late"));

    bus.publish("matchStarted", started);

    expect(log).toEqual(["late:matchStarted", "late:matchEnded"]);
  });

  it("come after the rest of a publishAll batch, so every listener sees the same order", () => {
    const log: string[] = [];
    bus.subscribe(recordInto(log, "early"));
    bus.subscribe({ matchStarted: () => bus.publish("matchEnded", ended) });
    bus.subscribe(recordInto(log, "late"));

    bus.publishAll([
      ["matchStarted", started],
      ["matchUpdates", updates],
    ]);

    expect(log).toEqual([
      "early:matchStarted",
      "late:matchStarted",
      "early:matchUpdates",
      "late:matchUpdates",
      "early:matchEnded",
      "late:matchEnded",
    ]);
  });

  it("queue in the order they were published", () => {
    const log: string[] = [];
    bus.subscribe({
      matchStarted: () => {
        bus.publish("matchUpdates", updates);
        bus.publish("matchEnded", ended);
      },
      matchUpdates: () => void log.push("matchUpdates"),
      matchEnded: () => void log.push("matchEnded"),
    });

    bus.publish("matchStarted", started);

    expect(log).toEqual(["matchUpdates", "matchEnded"]);
  });

  it("are still delivered when the listener that published them throws", () => {
    const heard = { matchEnded: vi.fn() };
    bus.subscribe({
      matchStarted: () => {
        bus.publish("matchEnded", ended);
        throw new Error("listener boom");
      },
    });
    bus.subscribe(heard);

    bus.publish("matchStarted", started);

    expect(heard.matchEnded).toHaveBeenCalledExactlyOnceWith(ended);
    // The next publish starts a fresh dispatch: nothing is left over from the last one
    bus.publish("matchEnded", ended);
    expect(heard.matchEnded).toHaveBeenCalledTimes(2);
  });
});
