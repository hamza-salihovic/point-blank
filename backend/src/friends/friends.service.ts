import { ConflictException, HttpException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { FriendData, PublicUser, UserId, userIdSchema } from "@pointblank/shared";
import type { Prisma } from "../generated/prisma/client";
import { FriendshipStatus } from "../generated/prisma/enums";
import { toPublicUser } from "../presence/presence-policy";
import { PresenceStore } from "../presence/presence-store";

export type FriendshipChangeListener = (userA: UserId, userB: UserId) => void;

// Every row between two users, whichever direction it points
function between(userA: UserId, userB: UserId) {
	return ({
		OR: [
			{ requesterId: userA, targetId: userB },
			{ requesterId: userB, targetId: userA },
		],
	});
}

// The other user of one of my rows
export function peerOf(row: { requesterId: UserId, targetId: UserId }, me: UserId): UserId {
	return (row.requesterId === me ? row.targetId : row.requesterId);
}

@Injectable()
export class FriendsService {
	private readonly logger = new Logger(FriendsService.name);
	private readonly changeListeners = new Set<FriendshipChangeListener>();

	constructor(
		private readonly prismaService: PrismaService,
		private readonly presenceStore: PresenceStore,
	) {}

	async list(me: UserId): Promise<FriendData> {
		const friendData: FriendData = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: []
		};

		//only the public fields: a whole User row also holds the email and password hash
		const publicUser = {select: {id: true, username: true, avatarUrl: true, lastOnline: true}};
		const query = await this.prismaService.friendship.findMany({
			include: {requester: publicUser, target: publicUser},
			where: {OR: [{requesterId: me}, {targetId: me}]}
		});

		//a block in either direction hides any other relationship with that user
		const blockedPeers = new Set<UserId>();
		for (const entry of query) {
			if (entry.status === FriendshipStatus.BLOCKED) {
				blockedPeers.add(peerOf(entry, me));
			}
		}

		for (const entry of query) {
			if (entry.status !== FriendshipStatus.BLOCKED && blockedPeers.has(peerOf(entry, me))) {
				continue;
			}

			const userIsTarget = entry.targetId === me;
			const peer = userIsTarget ? entry.requester : entry.target;
			const user: PublicUser = toPublicUser(
				peer,
				this.presenceStore.getStatus(peer.id),
				entry.status === FriendshipStatus.BLOCKED
			);

			//sort user into categories
			switch (entry.status) {
				case FriendshipStatus.ACCEPTED: {
					friendData.friends.push(user);
					break;
				}
				case FriendshipStatus.PENDING: {
					if (userIsTarget) {
						friendData.incoming.push(user);
					}
					else {
						friendData.outgoing.push(user);
					}
					break;
				}
				case FriendshipStatus.BLOCKED: {
					if (!userIsTarget) {
						friendData.blocked.push(user);
					}
					break;
				}
			}
		}

		return (friendData);
	}

	//the user an :id in the URL points to: 400 if it's malformed or my own, 404 if nobody has it
	async resolveTarget(id: string, me: UserId, selfMessage: string): Promise<UserId> {
		const parsed = userIdSchema.safeParse(id);
		if (!parsed.success) {
			throw new HttpException("Malformatted user ID", 400);
		}
		if (parsed.data === me) {
			throw new HttpException(selfMessage, 400);
		}

		const user = await this.prismaService.user.findUnique({
			select: {id: true},
			where: {id: parsed.data}
		});
		if (user === null) {
			throw new HttpException("No such user \"" + parsed.data + "\"", 404);
		}
		return (user.id);
	}

	async isBlockedBetween(user: UserId, target: UserId): Promise<boolean> {
		if (user === target) {
			return (false);
		}
		return ((await this.getBlockedPeerIds(user, [target])).has(target));
	}

	async getBlockedPeerIds(viewer: UserId, targets: readonly UserId[]): Promise<Set<UserId>> {
		const ids = [...targets];
		if (ids.length === 0) {
			return (new Set());
		}

		const rows = await this.prismaService.friendship.findMany({
			select: { requesterId: true, targetId: true },
			where: {
				OR: [
					{ requesterId: viewer, targetId: { in: ids } },
					{ requesterId: { in: ids }, targetId: viewer },
				],
				status: FriendshipStatus.BLOCKED,
			},
		});

		const blocked = new Set<UserId>();
		for (const row of rows) {
			blocked.add(peerOf(row, viewer));
		}
		return (blocked);
	}

	// A block in either direction wins over a leftover ACCEPTED row
	async areFriends(userA: UserId, userB: UserId): Promise<boolean> {
		if (userA === userB) {
			return (false);
		}

		const rows = await this.prismaService.friendship.findMany({
			select: { status: true },
			where: {
				...between(userA, userB),
				status: { in: [FriendshipStatus.ACCEPTED, FriendshipStatus.BLOCKED] },
			},
		});
		return (rows.length > 0 && rows.every((row) => row.status === FriendshipStatus.ACCEPTED));
	}

	// Leaves out anyone with a block in either direction, like areFriends
	async getAcceptedFriendIds(user: UserId): Promise<UserId[]> {
		const rows = await this.prismaService.friendship.findMany({
			select: { requesterId: true, targetId: true, status: true },
			where: {
				OR: [{ requesterId: user }, { targetId: user }],
				status: { in: [FriendshipStatus.ACCEPTED, FriendshipStatus.BLOCKED] },
			},
		});

		const accepted = new Set<UserId>();
		const blocked = new Set<UserId>();
		for (const row of rows) {
			(row.status === FriendshipStatus.BLOCKED ? blocked : accepted).add(peerOf(row, user));
		}
		return ([...accepted].filter((peerId) => !blocked.has(peerId)));
	}

	// Sends a friend request, or accepts the one the target already sent
	async sendRequest(me: UserId, target: UserId): Promise<void> {
		const accepted = await this.withPairLock(me, target, async (tx) => {
			const rows = await tx.friendship.findMany({
				select: { requesterId: true, status: true },
				where: between(me, target),
			});

			// A block wins over whatever other row exists
			if (rows.some((row) => row.status === FriendshipStatus.BLOCKED)) {
				throw new NotFoundException("User is in a blocking relationship.");
			}
			if (rows.some((row) => row.status === FriendshipStatus.ACCEPTED)) {
				throw new ConflictException("Already friends with user");
			}
			if (rows.some((row) => row.requesterId === me)) {
				throw new ConflictException("Pending request already present");
			}

			// Only a request from the target can be left
			if (rows.length > 0) {
				if (!(await this.acceptPending(tx, target, me))) {
					throw new ConflictException("Friend request is no longer pending");
				}
				return (true);
			}

			await tx.friendship.create({ data: { requesterId: me, targetId: target } });
			return (false);
		});

		if (accepted) {
			this.notifyFriendshipChange(me, target);
		}
	}

	async acceptRequest(me: UserId, requester: UserId): Promise<void> {
		await this.withPairLock(me, requester, async (tx) => {
			const block = await tx.friendship.findFirst({
				select: { status: true },
				where: { ...between(me, requester), status: FriendshipStatus.BLOCKED },
			});
			if (block !== null || !(await this.acceptPending(tx, requester, me))) {
				throw new NotFoundException(`No pending friend request between you and "${requester}"`);
			}
		});
		this.notifyFriendshipChange(me, requester);
	}

	// Ends a friendship, or declines or withdraws a request. Blocks stay.
	async removeFriend(me: UserId, target: UserId): Promise<void> {
		const removed = await this.withPairLock(me, target, (tx) => this.deleteUnblocked(tx, me, target));
		if (removed.length === 0) {
			throw new NotFoundException("User is not a friend");
		}
		this.notifyIfFriendshipEnded(me, target, removed);
	}

	// Removes any friendship or request and creates the block, or does neither
	async blockUser(me: UserId, target: UserId): Promise<void> {
		const removed = await this.withPairLock(me, target, async (tx) => {
			const pair = { requesterId: me, targetId: target };
			const existing = await tx.friendship.findUnique({
				select: { status: true },
				where: { requesterId_targetId: pair, status: FriendshipStatus.BLOCKED },
			});
			if (existing !== null) {
				throw new ConflictException("User is already blocked");
			}

			const deleted = await this.deleteUnblocked(tx, me, target);
			await tx.friendship.create({ data: { ...pair, status: FriendshipStatus.BLOCKED } });
			return (deleted);
		});
		this.notifyIfFriendshipEnded(me, target, removed);
	}

	// Does nothing if the target wasn't blocked
	async unblockUser(me: UserId, target: UserId): Promise<void> {
		await this.withPairLock(me, target, async (tx) => {
			const { count } = await tx.friendship.deleteMany({
				where: { requesterId: me, targetId: target, status: FriendshipStatus.BLOCKED },
			});
			// A leftover row that the block was hiding must not come back as a friendship
			if (count > 0) {
				await this.deleteUnblocked(tx, me, target);
			}
		});
	}

	onFriendshipChange(listener: FriendshipChangeListener): () => void {
		this.changeListeners.add(listener);
		return () => {
			this.changeListeners.delete(listener);
		};
	}

	private notifyFriendshipChange(userA: UserId, userB: UserId): void {
		for (const listener of this.changeListeners) {
			try {
				listener(userA, userB);
			} catch (error) {
				this.logger.error("Friendship change listener failed", error);
			}
		}
	}

	private notifyIfFriendshipEnded(userA: UserId, userB: UserId, removed: { status: FriendshipStatus }[]): void {
		if (removed.some((row) => row.status === FriendshipStatus.ACCEPTED)) {
			this.notifyFriendshipChange(userA, userB);
		}
	}

	// Runs the writes between two users one at a time. Row locks are not enough: two requests
	// that both find no row yet have nothing to lock, and would both create one. The sort gives
	// both users the same lock. Postgres releases it when the transaction ends.
	private withPairLock<T>(
		userA: UserId,
		userB: UserId,
		run: (tx: Prisma.TransactionClient) => Promise<T>,
	): Promise<T> {
		const key = [userA, userB].sort().join(":");
		return (this.prismaService.$transaction(async (tx) => {
			await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
			return (run(tx));
		}));
	}

	// False if the request is gone or no longer pending. The status check is part of the write, so
	// even a write that skipped the pair lock can't get its block overwritten.
	private async acceptPending(tx: Prisma.TransactionClient, requester: UserId, target: UserId): Promise<boolean> {
		const { count } = await tx.friendship.updateMany({
			where: { requesterId: requester, targetId: target, status: FriendshipStatus.PENDING },
			data: { status: FriendshipStatus.ACCEPTED },
		});
		return (count > 0);
	}

	// Deletes any friendship or request between two users and returns what it deleted. Raw SQL
	// because RETURNING gives the status at the moment of deletion, and Prisma has no
	// deleteManyAndReturn.
	private deleteUnblocked(
		tx: Prisma.TransactionClient,
		userA: UserId,
		userB: UserId,
	): Promise<{ status: FriendshipStatus }[]> {
		return (tx.$queryRaw<{ status: FriendshipStatus }[]>`
			DELETE FROM "Friendship"
			WHERE (("requesterId" = ${userA} AND "targetId" = ${userB})
				OR ("requesterId" = ${userB} AND "targetId" = ${userA}))
				AND "status" <> 'BLOCKED'
			RETURNING "status"`);
	}
}
