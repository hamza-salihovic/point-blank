import { Inject, Injectable } from "@nestjs/common";

// How many chat:send one user may make per window (CHAT_RATE_LIMIT in shared).
// Injected, so tests can loosen it.
export const SEND_RATE_LIMIT = Symbol("SEND_RATE_LIMIT");

export type RateLimit = { messages: number; windowMs: number };

// chat:typing and chat:read, each with its own budget, so neither uses up the other or chat:send
export const TYPING_RATE_LIMIT: RateLimit = { messages: 5, windowMs: 5_000 };
export const READ_RATE_LIMIT: RateLimit = { messages: 10, windowMs: 5_000 };

// A sliding window per user, in memory: one backend process, and a restart forgetting
// the last few seconds is harmless. Per user, not per socket, so more tabs don't mean
// more messages. Holds at most `messages` timestamps for each user who sent something
// in about the last two windows.
@Injectable()
export class ChatRateLimiter {
  private readonly sends = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(@Inject(SEND_RATE_LIMIT) private readonly limit: RateLimit) {}

  get trackedUsers(): number {
    return this.sends.size;
  }

  // Records the send and answers true, or answers false without recording it, so
  // retrying while refused doesn't push the wait back
  tryAcquire(userId: string, now: number = Date.now()): boolean {
    this.sweep(now);
    const recent = (this.sends.get(userId) ?? []).filter((at) => now - at < this.limit.windowMs);
    if (recent.length >= this.limit.messages) {
      this.sends.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.sends.set(userId, recent);
    return true;
  }

  // Forgets the users whose sends have all left the window. At most once per window, so
  // the cost stays one pass over the map every few seconds, however busy the chat is.
  private sweep(now: number): void {
    if (now - this.lastSweep < this.limit.windowMs) {
      return;
    }
    this.lastSweep = now;
    for (const [userId, sends] of this.sends) {
      if (sends.every((at) => now - at >= this.limit.windowMs)) {
        this.sends.delete(userId);
      }
    }
  }
}
