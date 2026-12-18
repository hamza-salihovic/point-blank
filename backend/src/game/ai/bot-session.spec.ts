import type { GameUpdate } from "@pointblank/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Bot } from "./bot";
import { BotSession } from "./bot-session";

const HUMAN_ID = "00000000-0000-4000-8000-000000000001";
const BOT_ID = "bot:normal" as const;

function openingUpdates(firstTurn: string): GameUpdate[] {
  return [
    { type: "match_start", players: [HUMAN_ID, BOT_ID], maxRounds: 3 },
    { type: "round_start", round: 1, hp: { [HUMAN_ID]: 3, [BOT_ID]: 3 } },
    { type: "loadout_announcement", shellCounts: { live: 2, blank: 1 } },
    { type: "turn_start", playerId: firstTurn },
  ];
}

describe("BotSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("schedules a shot after the configured delay only when it is the bot's turn", () => {
    const onShoot = vi.fn();
    const onError = vi.fn();
    const delayMs = vi.fn(() => 250);
    const session = new BotSession(
      new Bot("normal"),
      { onShoot, onError },
      delayMs,
    );

    session.receive(openingUpdates(HUMAN_ID));
    vi.advanceTimersByTime(500);
    expect(onShoot).not.toHaveBeenCalled();

    const turnUpdate: GameUpdate[] = [{ type: "turn_start", playerId: BOT_ID }];
    session.receive(turnUpdate);
    expect(delayMs).toHaveBeenCalledWith(turnUpdate);

    vi.advanceTimersByTime(249);
    expect(onShoot).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onShoot).toHaveBeenCalledExactlyOnceWith("opponent");
    expect(onError).not.toHaveBeenCalled();
  });

  it("cancels pending shots on pause and reschedules on resume", () => {
    const onShoot = vi.fn();
    const onError = vi.fn();
    const session = new BotSession(
      new Bot("normal"),
      { onShoot, onError },
      () => 300,
    );

    session.receive(openingUpdates(BOT_ID));
    vi.advanceTimersByTime(150);
    session.pause();

    vi.advanceTimersByTime(1000);
    expect(onShoot).not.toHaveBeenCalled();

    session.resume();
    vi.advanceTimersByTime(299);
    expect(onShoot).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onShoot).toHaveBeenCalledExactlyOnceWith("opponent");
    expect(onError).not.toHaveBeenCalled();
  });

  it("ignores resume when not paused so an active timer is not reset", () => {
    const onShoot = vi.fn();
    const delayMs = vi.fn(() => 300);
    const session = new BotSession(
      new Bot("normal"),
      { onShoot, onError: vi.fn() },
      delayMs,
    );

    session.receive(openingUpdates(BOT_ID));
    vi.advanceTimersByTime(200);
    session.resume();

    expect(delayMs).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(100);
    expect(onShoot).toHaveBeenCalledExactlyOnceWith("opponent");
  });

  it("cancels pending shots on dispose and ignores later calls", () => {
    const onShoot = vi.fn();
    const onError = vi.fn();
    const session = new BotSession(
      new Bot("normal"),
      { onShoot, onError },
      () => 100,
    );

    session.receive(openingUpdates(BOT_ID));
    session.dispose();
    session.resume();
    session.receive([{ type: "turn_start", playerId: BOT_ID }]);

    vi.advanceTimersByTime(500);
    expect(onShoot).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("reports invalid delays via onError and disposes the session", () => {
    const onShoot = vi.fn();
    const onError = vi.fn();
    const session = new BotSession(
      new Bot("normal"),
      { onShoot, onError },
      () => -1,
    );

    session.receive(openingUpdates(BOT_ID));
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(RangeError);

    session.receive([{ type: "turn_start", playerId: BOT_ID }]);
    vi.advanceTimersByTime(500);
    expect(onError).toHaveBeenCalledOnce();
    expect(onShoot).not.toHaveBeenCalled();
  });

  it("reports chooseTarget errors via onError, disposes, and swallows throwing onError in timers", () => {
    const onShoot = vi.fn();
    const onError = vi.fn((error: unknown) => {
      void error;
      throw new Error("handler boom");
    });
    const bot = new Bot("normal");
    vi.spyOn(bot, "chooseTarget").mockImplementation(() => {
      throw new Error("choose failed");
    });
    const session = new BotSession(bot, { onShoot, onError }, () => 50);

    session.receive(openingUpdates(BOT_ID));
    expect(() => vi.advanceTimersByTime(50)).not.toThrow();
    expect(onError).toHaveBeenCalledOnce();
    expect((onError.mock.calls[0]?.[0] as Error).message).toBe("choose failed");

    session.receive([{ type: "turn_start", playerId: BOT_ID }]);
    vi.advanceTimersByTime(500);
    expect(onError).toHaveBeenCalledOnce();
    expect(onShoot).not.toHaveBeenCalled();
  });
});
