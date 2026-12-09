import { Inject, Injectable } from "@nestjs/common";

// How many chat:send one user may make per window (CHAT_RATE_LIMIT in shared).
// Injected, so tests can loosen it.
export const SEND_RATE_LIMIT = Symbol("SEND_RATE_LIMIT");

export type RateLimit = { messages: number; windowMs: number };

// A sliding window per user, in memory: one backend process, and a restart forgetting
// the last few seconds is harmless. Per user, not per socket, so more tabs don't mean
// more messages. Holds at most `messages` timestamps for each user who sent something.
@Injectable()
export class ChatRateLimiter {
  private readonly sends = new Map<string, number[]>();

  constructor(@Inject(SEND_RATE_LIMIT) private readonly limit: RateLimit) {}

  // Records the send and answers true, or answers false without recording it, so
  // retrying while refused doesn't push the wait back
  tryAcquire(userId: string, now: number = Date.now()): boolean {
    const recent = (this.sends.get(userId) ?? []).filter((at) => now - at < this.limit.windowMs);
    if (recent.length >= this.limit.messages) {
      this.sends.set(userId, recent);
      return false;
    }
    recent.push(now);
    this.sends.set(userId, recent);
    return true;
  }
}
