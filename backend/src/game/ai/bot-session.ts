import type { BotId, GameUpdate, ShotTarget } from "@pointblank/shared";
import type { Bot } from "./bot";

/** Callbacks invoked by a `BotSession` when it acts or fails asynchronously. */
export type BotSessionHandlers = {
  readonly onShoot: (target: ShotTarget) => void;
  readonly onError: (error: unknown) => void;
};

/**
 * Timed match driver around a synchronous `Bot`: observes broadcast `GameUpdate[]`
 * batches, schedules thinking delays when it is the bot's turn, and supports
 * pause/resume/dispose lifecycle control.
 */
export class BotSession {
  readonly #bot: Bot;
  readonly #handlers: BotSessionHandlers;
  readonly #delayMs: (lastUpdates: readonly GameUpdate[]) => number;
  #timer: NodeJS.Timeout | undefined;
  #paused = false;
  #disposed = false;

  constructor(
    bot: Bot,
    handlers: BotSessionHandlers,
    delayMs: (lastUpdates: readonly GameUpdate[]) => number = (updates) =>
      bot.thinkingDelayMs(updates),
  ) {
    this.#bot = bot;
    this.#handlers = handlers;
    this.#delayMs = delayMs;
  }

  get botId(): BotId {
    return this.#bot.botId;
  }

  /** Feeds broadcast updates to the bot and schedules a shot if it is now the bot's turn. */
  receive(updates: readonly GameUpdate[]): void {
    if (this.#disposed) {
      return;
    }
    try {
      this.#bot.observe(updates);
      this.#syncTimer(updates);
    } catch (error) {
      this.#fail(error);
    }
  }

  /** Pauses scheduled shots (cancels any pending timer) until `resume()`. */
  pause(): void {
    if (this.#disposed) {
      return;
    }
    this.#paused = true;
    this.#clearTimer();
  }

  /** Unpauses a paused session and schedules a shot if it is currently the bot's turn. */
  resume(): void {
    if (this.#disposed || !this.#paused) {
      return;
    }
    this.#paused = false;
    try {
      this.#syncTimer([]);
    } catch (error) {
      this.#fail(error);
    }
  }

  /** Permanently stops this session and cancels any pending timer. */
  dispose(): void {
    this.#disposed = true;
    this.#clearTimer();
  }

  #syncTimer(lastUpdates: readonly GameUpdate[]): void {
    this.#clearTimer();
    if (
      this.#disposed ||
      this.#paused ||
      this.#bot.status !== "running" ||
      !this.#bot.isMyTurn
    ) {
      return;
    }

    const delayMs = this.#delayMs(lastUpdates);
    if (!Number.isFinite(delayMs) || delayMs < 0) {
      throw new RangeError(`Invalid bot delay: ${delayMs}`);
    }

    this.#timer = setTimeout(() => {
      this.#timer = undefined;
      if (this.#disposed || this.#paused) {
        return;
      }
      // No Nest handler around a timer, so nothing may be thrown out of it
      try {
        const target = this.#bot.chooseTarget();
        this.#handlers.onShoot(target);
      } catch (error) {
        this.#fail(error);
      }
    }, delayMs);
  }

  #fail(error: unknown): void {
    if (this.#disposed) {
      return;
    }
    this.dispose();
    try {
      this.#handlers.onError(error);
    } catch {
      // Last resort: never let an error handler throw out of a timer callback
    }
  }

  #clearTimer(): void {
    if (this.#timer) {
      clearTimeout(this.#timer);
      this.#timer = undefined;
    }
  }
}
