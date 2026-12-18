import type { PresenceStatus, UserId } from "@pointblank/shared";

export type PresenceTransition = {
  readonly changed: boolean;
  readonly status: PresenceStatus;
};

/**
 * In-memory presence state machine (no NestJS or database dependencies).
 *
 * Precedence: IN_GAME > ONLINE > OFFLINE. A user is ONLINE while at least one socket is
 * connected or while the offline grace timer after their last disconnect is pending.
 */
export class PresenceStore {
  private readonly socketsByUser = new Map<UserId, Set<string>>();
  private readonly inGame = new Set<UserId>();
  private readonly graceTimers = new Map<UserId, NodeJS.Timeout>();
  private graceExpired: ((userId: UserId) => void) | undefined;

  constructor(private readonly offlineGraceMs: number) {}

  /** Registers the single callback fired when a grace timer moves a user to OFFLINE. */
  onGraceExpired(cb: (userId: UserId) => void): () => void {
    this.graceExpired = cb;
    return () => {
      if (this.graceExpired === cb) {
        this.graceExpired = undefined;
      }
    };
  }

  getStatus(userId: UserId): PresenceStatus {
    if (this.inGame.has(userId)) {
      return "IN_GAME";
    }
    if (this.socketsByUser.has(userId) || this.graceTimers.has(userId)) {
      return "ONLINE";
    }
    return "OFFLINE";
  }

  /** Returns every user currently ONLINE (including in grace) or IN_GAME. */
  getActiveUserIds(): UserId[] {
    return [
      ...new Set<UserId>([
        ...this.socketsByUser.keys(),
        ...this.graceTimers.keys(),
        ...this.inGame,
      ]),
    ];
  }

  addSocket(userId: UserId, socketId: string): PresenceTransition {
    return this.track(userId, () => {
      this.cancelGrace(userId);
      const sockets = this.socketsByUser.get(userId) ?? new Set<string>();
      sockets.add(socketId);
      this.socketsByUser.set(userId, sockets);
    });
  }

  removeSocket(userId: UserId, socketId: string): PresenceTransition {
    return this.track(userId, () => {
      const sockets = this.socketsByUser.get(userId);
      if (!sockets?.delete(socketId) || sockets.size > 0) {
        return;
      }
      this.socketsByUser.delete(userId);
      // IN_GAME users stay IN_GAME (the match keeps their seat); otherwise hold ONLINE during grace.
      if (!this.inGame.has(userId) && this.offlineGraceMs > 0) {
        this.armGrace(userId);
      }
    });
  }

  setInGame(userId: UserId): PresenceTransition {
    return this.track(userId, () => {
      this.cancelGrace(userId);
      this.inGame.add(userId);
    });
  }

  /** A match ending with zero sockets (e.g. forfeit) goes straight to OFFLINE, no grace. */
  clearInGame(userId: UserId): PresenceTransition {
    return this.track(userId, () => {
      this.inGame.delete(userId);
    });
  }

  clear(): void {
    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }
    this.graceTimers.clear();
    this.socketsByUser.clear();
    this.inGame.clear();
  }

  private track(userId: UserId, mutate: () => void): PresenceTransition {
    const previous = this.getStatus(userId);
    mutate();
    const status = this.getStatus(userId);
    return { changed: previous !== status, status };
  }

  private armGrace(userId: UserId): void {
    const timer = setTimeout(() => {
      this.graceTimers.delete(userId);
      this.graceExpired?.(userId);
    }, this.offlineGraceMs);
    timer.unref();
    this.graceTimers.set(userId, timer);
  }

  private cancelGrace(userId: UserId): void {
    const timer = this.graceTimers.get(userId);
    if (timer) {
      clearTimeout(timer);
      this.graceTimers.delete(userId);
    }
  }
}
