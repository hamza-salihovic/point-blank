import { describe, expect, it } from "vitest";
import {
  MASKED_PRESENCE_SNAPSHOT,
  resolvePresenceSnapshot,
  toPublicUser,
} from "./presence-policy";

const BOB = "00000000-0000-4000-8000-000000000002";
const LAST_ONLINE = new Date("2026-12-10T20:00:00.000Z");
const ONLINE = { status: "ONLINE", lastOnline: null } as const;

describe("resolvePresenceSnapshot", () => {
  it("always masks blocked viewers as OFFLINE with null lastOnline", () => {
    expect(resolvePresenceSnapshot("ONLINE", LAST_ONLINE, true)).toEqual(MASKED_PRESENCE_SNAPSHOT);
    expect(resolvePresenceSnapshot("IN_GAME", LAST_ONLINE, true)).toEqual(MASKED_PRESENCE_SNAPSHOT);
    expect(resolvePresenceSnapshot("OFFLINE", LAST_ONLINE, true)).toEqual(MASKED_PRESENCE_SNAPSHOT);
  });

  it("shows live status to non-blocked viewers and only exposes lastOnline while OFFLINE", () => {
    expect(resolvePresenceSnapshot("ONLINE", LAST_ONLINE)).toEqual(ONLINE);
    expect(resolvePresenceSnapshot("IN_GAME", LAST_ONLINE)).toEqual({
      status: "IN_GAME",
      lastOnline: null,
    });
    expect(resolvePresenceSnapshot("OFFLINE", LAST_ONLINE)).toEqual({
      status: "OFFLINE",
      lastOnline: LAST_ONLINE.toISOString(),
    });
    expect(resolvePresenceSnapshot("OFFLINE", null)).toEqual({
      status: "OFFLINE",
      lastOnline: null,
    });
  });
});

describe("toPublicUser", () => {
  const source = { id: BOB, username: "bob", avatarUrl: "/avatars/bob.png", lastOnline: LAST_ONLINE };

  it("strips internal fields and attaches the resolved presence", () => {
    expect(toPublicUser(source, "ONLINE")).toEqual({
      id: BOB,
      username: "bob",
      avatarUrl: "/avatars/bob.png",
      presence: ONLINE,
    });
  });

  it("masks presence when blocked", () => {
    expect(toPublicUser(source, "ONLINE", true).presence).toEqual(MASKED_PRESENCE_SNAPSHOT);
  });
});
