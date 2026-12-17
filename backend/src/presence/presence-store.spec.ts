import type { UserId } from "@pointblank/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PresenceStore } from "./presence-store";

const ALICE = "00000000-0000-4000-8000-000000000001";
const BOB = "00000000-0000-4000-8000-000000000002";

function graceStore(graceMs = 5_000) {
  const expired: UserId[] = [];
  const store = new PresenceStore(graceMs);
  store.onGraceExpired((userId) => expired.push(userId));
  return { store, expired };
}

describe("PresenceStore", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tracks multi-tab sockets and goes OFFLINE immediately when grace is 0", () => {
    const store = new PresenceStore(0);
    expect(store.getStatus(ALICE)).toBe("OFFLINE");

    expect(store.addSocket(ALICE, "s1")).toEqual({ changed: true, status: "ONLINE" });
    // Duplicate socket id and second tab cause no transition
    expect(store.addSocket(ALICE, "s1")).toEqual({ changed: false, status: "ONLINE" });
    expect(store.addSocket(ALICE, "s2")).toEqual({ changed: false, status: "ONLINE" });

    // Unknown socket and closing one of two tabs stay ONLINE
    expect(store.removeSocket(ALICE, "unknown")).toEqual({ changed: false, status: "ONLINE" });
    expect(store.removeSocket(ALICE, "s1")).toEqual({ changed: false, status: "ONLINE" });

    // Closing the last tab goes OFFLINE; duplicate disconnect is a no-op
    expect(store.removeSocket(ALICE, "s2")).toEqual({ changed: true, status: "OFFLINE" });
    expect(store.removeSocket(ALICE, "s2")).toEqual({ changed: false, status: "OFFLINE" });
  });

  it("holds ONLINE during the offline grace window and cancels on reconnect", () => {
    vi.useFakeTimers();
    const { store, expired } = graceStore();

    store.addSocket(ALICE, "s1");
    expect(store.removeSocket(ALICE, "s1")).toEqual({ changed: false, status: "ONLINE" });

    vi.advanceTimersByTime(3_000);
    expect(store.addSocket(ALICE, "s2")).toEqual({ changed: false, status: "ONLINE" });

    vi.advanceTimersByTime(5_000);
    expect(expired).toEqual([]);
    expect(store.getStatus(ALICE)).toBe("ONLINE");
  });

  it("fires the grace callback once the window expires", () => {
    vi.useFakeTimers();
    const { store, expired } = graceStore();

    store.addSocket(ALICE, "s1");
    store.removeSocket(ALICE, "s1");
    vi.advanceTimersByTime(4_999);
    expect(expired).toEqual([]);

    vi.advanceTimersByTime(1);
    expect(expired).toEqual([ALICE]);
    expect(store.getStatus(ALICE)).toBe("OFFLINE");
  });

  it("stops calling an unsubscribed grace callback", () => {
    vi.useFakeTimers();
    const store = new PresenceStore(1_000);
    const expired: UserId[] = [];
    const unsubscribe = store.onGraceExpired((userId) => expired.push(userId));
    unsubscribe();

    store.addSocket(ALICE, "s1");
    store.removeSocket(ALICE, "s1");
    vi.advanceTimersByTime(1_000);
    expect(expired).toEqual([]);
  });

  it("enforces IN_GAME > ONLINE > OFFLINE across matches, reconnects, and forfeit", () => {
    vi.useFakeTimers();
    const { store, expired } = graceStore();

    store.addSocket(ALICE, "s1");
    expect(store.setInGame(ALICE)).toEqual({ changed: true, status: "IN_GAME" });

    // Socket drops mid-match: stays IN_GAME and no grace timer is armed
    expect(store.removeSocket(ALICE, "s1")).toEqual({ changed: false, status: "IN_GAME" });
    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);

    // Reconnect mid-match, then match ends while connected
    expect(store.addSocket(ALICE, "s2")).toEqual({ changed: false, status: "IN_GAME" });
    expect(store.clearInGame(ALICE)).toEqual({ changed: true, status: "ONLINE" });

    // Forfeit with zero sockets goes straight to OFFLINE without grace
    store.setInGame(ALICE);
    store.removeSocket(ALICE, "s2");
    expect(store.clearInGame(ALICE)).toEqual({ changed: true, status: "OFFLINE" });
    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);
  });

  it("cancels a pending grace timer when the user enters a match", () => {
    vi.useFakeTimers();
    const { store, expired } = graceStore();

    store.addSocket(ALICE, "s1");
    store.removeSocket(ALICE, "s1");
    expect(store.setInGame(ALICE)).toEqual({ changed: true, status: "IN_GAME" });

    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);
    expect(store.getStatus(ALICE)).toBe("IN_GAME");
  });

  it("clear() drops all state and cancels pending grace timers", () => {
    vi.useFakeTimers();
    const { store, expired } = graceStore();

    store.addSocket(ALICE, "a1");
    store.addSocket(BOB, "b1");
    store.removeSocket(BOB, "b1");
    store.setInGame(ALICE);

    store.clear();
    expect(store.getStatus(ALICE)).toBe("OFFLINE");
    expect(store.getStatus(BOB)).toBe("OFFLINE");

    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);
  });

  it("getActiveUserIds() returns unique users who are ONLINE, in grace, or IN_GAME", () => {
    vi.useFakeTimers();
    const { store } = graceStore();

    store.addSocket(ALICE, "a1");
    store.setInGame(ALICE);
    store.addSocket(BOB, "b1");
    store.removeSocket(BOB, "b1"); // in grace

    expect(new Set(store.getActiveUserIds())).toEqual(new Set([ALICE, BOB]));

    vi.advanceTimersByTime(5_000);
    expect(store.getActiveUserIds()).toEqual([ALICE]);

    store.clear();
    expect(store.getActiveUserIds()).toEqual([]);
  });
});
