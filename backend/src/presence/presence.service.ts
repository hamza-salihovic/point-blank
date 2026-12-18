import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  isBotPlayer,
  userPresenceSchema,
  type PresenceSnapshot,
  type PresenceStatus,
  type UserId,
  type UserPresence,
} from "@pointblank/shared";
import type { Server } from "socket.io";
import { userChannel } from "../auth/socket-user";
import { FriendsService } from "../friends/friends.service";
import { GAME_EVENTS, type GameEvents, type MatchInfo } from "../game/events";
import { PrismaService } from "../prisma/prisma.service";
import { MASKED_PRESENCE_SNAPSHOT, resolvePresenceSnapshot } from "./presence-policy";
import { PresenceStore, type PresenceTransition } from "./presence-store";

function toEventPayload(userId: UserId, snapshot: PresenceSnapshot): UserPresence {
  return userPresenceSchema.parse({ userId, ...snapshot });
}

type SyncJob =
  // lastOnline: when the user came online or went offline, or null for a change between
  // ONLINE and IN_GAME, which isn't stored
  | { readonly kind: "transition"; readonly offline: boolean; readonly lastOnline: Date | null }
  | { readonly kind: "pair"; readonly peerId: UserId };

@Injectable()
export class PresenceService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PresenceService.name);
  // Serializes DB writes, friend broadcasts, and pair syncs per user so async awaits
  // never deliver an older status after a newer one or leak status to an ex-friend.
  private readonly chains = new Map<UserId, Promise<void>>();
  // Friends whose friendship with the user changed and whose pair sync hasn't started yet. Jobs
  // already running looked the friendship up before the change, so they must not send to them.
  private readonly pendingPairs = new Map<UserId, Set<UserId>>();
  // When each user went offline, until that is stored. Shutdown writes what is left.
  private readonly unsavedOffline = new Map<UserId, Date>();
  // Last non-offline status ALL friends have (dedup). syncPair never sets it, and removes it
  // when it gives one friend a different status.
  private readonly lastBroadcast = new Map<UserId, PresenceStatus>();
  private readonly unsubscribers: (() => void)[] = [];
  private server: Server | undefined;
  private destroyed = false;

  constructor(
    private readonly store: PresenceStore,
    private readonly prisma: PrismaService,
    private readonly friends: FriendsService,
    @Inject(GAME_EVENTS) private readonly gameEvents: GameEvents,
  ) {}

  onModuleInit(): void {
    this.unsubscribers.push(
      this.store.onGraceExpired((userId) => {
        this.enqueueOffline(userId);
      }),
      this.gameEvents.subscribe({
        matchStarted: ({ match }) => this.applyToHumans(match, (id) => this.store.setInGame(id)),
        matchEnded: ({ match }) => this.applyToHumans(match, (id) => this.store.clearInGame(id)),
      }),
      this.friends.onFriendshipChange((userA, userB) => {
        this.enqueuePairSync(userA, userB);
        this.enqueuePairSync(userB, userA);
      }),
    );
  }

  async onModuleDestroy(): Promise<void> {
    const activeUserIds = this.store.getActiveUserIds();
    const now = new Date();
    const stamps = new Map(this.unsavedOffline);
    for (const userId of activeUserIds) {
      stamps.set(userId, now);
    }

    this.destroyed = true;
    for (const unsubscribe of this.unsubscribers.splice(0)) {
      unsubscribe();
    }
    this.store.clear();
    this.lastBroadcast.clear();
    this.pendingPairs.clear();
    this.unsavedOffline.clear();

    // Everyone still active shares one timestamp, so they fit in one query
    const idsByStamp = new Map<Date, UserId[]>();
    for (const [userId, lastOnline] of stamps) {
      idsByStamp.set(lastOnline, [...(idsByStamp.get(lastOnline) ?? []), userId]);
    }
    await Promise.all(
      [...idsByStamp].map(async ([lastOnline, ids]) => {
        try {
          await this.prisma.user.updateMany({
            where: { id: { in: ids } },
            data: { lastOnline },
          });
        } catch (error: unknown) {
          this.logger.warn("Failed to stamp lastOnline on shutdown", error);
        }
      }),
    );
  }

  setServer(server: Server): void {
    this.server = server;
  }

  handleConnection(userId: UserId, socketId: string): void {
    if (this.destroyed) {
      return;
    }
    const transition = this.store.addSocket(userId, socketId);
    if (transition.changed) {
      this.enqueueUserSync(userId, {
        kind: "transition",
        offline: false,
        lastOnline: new Date(),
      });
    }
  }

  handleDisconnect(userId: UserId, socketId: string): void {
    if (this.destroyed) {
      return;
    }
    this.applyTransition(userId, this.store.removeSocket(userId, socketId));
  }

  // Bots have no presence, and the same bot ID can sit in several matches at once.
  private applyToHumans(match: MatchInfo, move: (userId: UserId) => PresenceTransition): void {
    for (const id of match.players) {
      if (!isBotPlayer(id)) {
        this.applyTransition(id, move(id));
      }
    }
  }

  private applyTransition(userId: UserId, transition: PresenceTransition): void {
    if (!transition.changed) {
      return;
    }
    if (transition.status === "OFFLINE") {
      this.enqueueOffline(userId);
    } else {
      this.enqueueUserSync(userId, { kind: "transition", offline: false, lastOnline: null });
    }
  }

  private enqueueOffline(userId: UserId): void {
    const lastOnline = new Date();
    this.unsavedOffline.set(userId, lastOnline);
    this.enqueueUserSync(userId, { kind: "transition", offline: true, lastOnline });
  }

  private enqueuePairSync(userId: UserId, peerId: UserId): void {
    const pending = this.pendingPairs.get(userId) ?? new Set<UserId>();
    // A waiting sync looks the friendship up when it starts, so it covers this change too
    if (pending.has(peerId)) {
      return;
    }
    this.pendingPairs.set(userId, pending.add(peerId));
    this.enqueueUserSync(userId, { kind: "pair", peerId });
  }

  private startPairSync(userId: UserId, peerId: UserId): void {
    const pending = this.pendingPairs.get(userId);
    pending?.delete(peerId);
    if (pending?.size === 0) {
      this.pendingPairs.delete(userId);
    }
  }

  private isPairPending(userId: UserId, peerId: UserId): boolean {
    return this.pendingPairs.get(userId)?.has(peerId) ?? false;
  }

  private enqueueUserSync(userId: UserId, job: SyncJob): void {
    if (this.destroyed) {
      return;
    }
    const next = (this.chains.get(userId) ?? Promise.resolve())
      .then(() => (this.destroyed ? undefined : this.runUserSync(userId, job)))
      .catch((error: unknown) => {
        this.logger.warn(`Presence sync failed for user ${userId}`, error);
      })
      .finally(() => {
        if (this.chains.get(userId) === next) {
          this.chains.delete(userId);
        }
      });
    this.chains.set(userId, next);
  }

  private runUserSync(userId: UserId, job: SyncJob): Promise<void> {
    if (job.kind === "pair") {
      return this.syncPair(userId, job.peerId);
    }
    return this.broadcastToFriends(userId, job.offline, job.lastOnline);
  }

  private async syncPair(userId: UserId, peerId: UserId): Promise<void> {
    this.startPairSync(userId, peerId);
    let row: { lastOnline: Date | null } | null = null;
    let friends = false;
    try {
      row = await this.prisma.user.findUnique({
        select: { lastOnline: true },
        where: { id: userId },
      });
      // Looked up last, so that little time passes between this check and the emit below
      friends = await this.friends.areFriends(userId, peerId);
    } catch (error: unknown) {
      // Masks on failure: an ex-friend or blocked user must not keep a real status. The next
      // broadcast then goes to every friend, so a new friend isn't left on the mask.
      this.logger.warn(`Presence pair sync failed for ${userId} -> ${peerId}`, error);
      this.lastBroadcast.delete(userId);
    }
    // If the friendship changed again meanwhile, the sync queued for that change answers
    if (this.destroyed || !this.server || this.isPairPending(userId, peerId)) {
      return;
    }
    // Live pushes go to accepted friends only, so mask on unfriend/block to avoid
    // leaving a stale ONLINE badge in the ex-friend's UI.
    const snapshot =
      row && friends
        ? resolvePresenceSnapshot(this.store.getStatus(userId), row.lastOnline)
        : MASKED_PRESENCE_SNAPSHOT;
    // This friend now has another status than the rest, so the next broadcast must not be
    // skipped as a repeat, even if the user is back to the old status by then
    if (friends && snapshot.status !== this.lastBroadcast.get(userId)) {
      this.lastBroadcast.delete(userId);
    }
    this.server.to(userChannel(peerId)).emit("presence:update", toEventPayload(userId, snapshot));
  }

  private async broadcastToFriends(
    userId: UserId,
    offline: boolean,
    lastOnline: Date | null,
  ): Promise<void> {
    if (lastOnline) {
      try {
        // updateMany affects 0 rows (no P2025) if the user was deleted meanwhile.
        const { count } = await this.prisma.user.updateMany({
          where: { id: userId },
          data: { lastOnline },
        });
        // Unless the user went offline again since, which a later job stores
        if (this.unsavedOffline.get(userId) === lastOnline) {
          this.unsavedOffline.delete(userId);
        }
        if (count === 0) {
          this.lastBroadcast.delete(userId);
          return;
        }
      } catch (error: unknown) {
        // Friends still get the new status; shutdown retries an offline stamp
        this.logger.warn(`Failed to store lastOnline for user ${userId}`, error);
      }
    }
    if (this.destroyed || !this.server) {
      return;
    }

    const friendIds = await this.friends.getAcceptedFriendIds(userId);
    if (this.destroyed || !this.server) {
      return;
    }

    // Read live status AFTER awaiting DB so we never broadcast stale state.
    const status = this.store.getStatus(userId);
    // If the user went OFFLINE while a non-offline job was in flight, let the queued
    // offline job behind us stamp fresh lastOnline and emit once.
    if (!offline && status === "OFFLINE") {
      return;
    }
    if (this.lastBroadcast.get(userId) === status) {
      return;
    }

    const snapshot = resolvePresenceSnapshot(status, status === "OFFLINE" ? lastOnline : null);
    const recipients = friendIds.filter((friendId) => !this.isPairPending(userId, friendId));
    if (recipients.length > 0) {
      this.server
        .to(recipients.map(userChannel))
        .emit("presence:update", toEventPayload(userId, snapshot));
    }
    if (status === "OFFLINE") {
      this.lastBroadcast.delete(userId);
    } else {
      this.lastBroadcast.set(userId, status);
    }
  }
}
