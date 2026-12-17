import { describe, expect, it } from "vitest";
import { ChatRateLimiter } from "./chat-rate-limit";

const limit = { messages: 5, windowMs: 5_000 };

// Sends `count` messages for `userId` at `now`, returns how many were allowed
function burst(limiter: ChatRateLimiter, userId: string, count: number, now: number): number {
  let allowed = 0;
  for (let i = 0; i < count; i++) {
    if (limiter.tryAcquire(userId, now)) {
      allowed++;
    }
  }
  return allowed;
}

describe("ChatRateLimiter", () => {
  it("allows the limit within the window and refuses the next one", () => {
    const limiter = new ChatRateLimiter(limit);

    expect(burst(limiter, "alice", 5, 1_000), "first five").toBe(5);
    expect(limiter.tryAcquire("alice", 1_000), "sixth").toBe(false);
  });

  it("allows again once the oldest send has left the window", () => {
    const limiter = new ChatRateLimiter(limit);
    limiter.tryAcquire("alice", 1_000);
    burst(limiter, "alice", 4, 3_000);

    expect(limiter.tryAcquire("alice", 5_999), "the first send is still inside").toBe(false);
    expect(limiter.tryAcquire("alice", 6_000), "the first send is out").toBe(true);
    expect(limiter.tryAcquire("alice", 6_000), "the next four are still inside").toBe(false);
  });

  it("doesn't count a refused send, so retrying doesn't push the wait back", () => {
    const limiter = new ChatRateLimiter(limit);
    burst(limiter, "alice", 5, 1_000);
    burst(limiter, "alice", 20, 4_000); // all refused

    expect(limiter.tryAcquire("alice", 6_000), "free again after the first burst").toBe(true);
  });

  it("counts every user on their own", () => {
    const limiter = new ChatRateLimiter(limit);
    burst(limiter, "alice", 5, 1_000);

    expect(limiter.tryAcquire("bob", 1_000), "bob").toBe(true);
    expect(limiter.tryAcquire("alice", 1_000), "alice").toBe(false);
  });

  // Not one entry per user who ever sent until the process restarts
  it("forgets a user once their sends have all left the window", () => {
    const limiter = new ChatRateLimiter(limit);
    burst(limiter, "alice", 6, 1_000); // the refused sixth doesn't keep her either
    limiter.tryAcquire("bob", 4_000);
    expect(limiter.trackedUsers, "both inside the window").toBe(2);

    limiter.tryAcquire("carol", 6_000);
    expect(limiter.trackedUsers, "alice is out, bob and carol are inside").toBe(2);
  });
});
