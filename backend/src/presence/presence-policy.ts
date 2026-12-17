import type { PresenceSnapshot, PresenceStatus, PublicUser, UserId } from "@pointblank/shared";

export type PublicUserSource = {
  readonly id: UserId;
  readonly username: string;
  readonly avatarUrl: string | null;
  readonly lastOnline: Date | null;
};

export const MASKED_PRESENCE_SNAPSHOT: PresenceSnapshot = { status: "OFFLINE", lastOnline: null };

/**
 * REST presence: anyone sees the target's live status unless a block exists between them,
 * in either direction, which masks it as OFFLINE. Live pushes go to accepted friends only
 * (PresenceService). `lastOnline` is only exposed while OFFLINE.
 */
export function resolvePresenceSnapshot(
  liveStatus: PresenceStatus,
  lastOnline: Date | null,
  blocked = false,
): PresenceSnapshot {
  if (blocked) {
    return MASKED_PRESENCE_SNAPSHOT;
  }
  return {
    status: liveStatus,
    lastOnline: liveStatus === "OFFLINE" && lastOnline ? lastOnline.toISOString() : null,
  };
}

export function toPublicUser(
  target: PublicUserSource,
  liveStatus: PresenceStatus,
  blocked = false,
): PublicUser {
  return {
    id: target.id,
    username: target.username,
    avatarUrl: target.avatarUrl,
    presence: resolvePresenceSnapshot(liveStatus, target.lastOnline, blocked),
  };
}
