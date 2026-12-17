import { Controller, Get, Post, Delete, Param, Req, UseGuards, HttpCode, HttpException } from "@nestjs/common";
import { FriendData, userIdSchema, UserId, PublicUser } from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FriendshipStatus } from "../generated/prisma/enums";
import { FriendsService, peerOf } from "./friends.service";

@Controller("friends")
@UseGuards(JwtAuthGuard)
export class FriendsController {

	constructor(
		private readonly prismaService: PrismaService,
		private readonly friendsService: FriendsService,
	) {}

	@Get()
	async getAllFriends(@Req() req: AuthedRequest): Promise<FriendData> {
		const friendData: FriendData = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: []
		};

		const me = req.userId; //get userId from auth cookie

		//only the public fields: a whole User row also holds the email and password hash
		const publicUser = {select: {id: true, username: true, avatarUrl: true}};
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
			const user: PublicUser = userIsTarget ? entry.requester : entry.target;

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

	@Post(":id")
	async sendFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.resolveTarget(id, req.userId, "Cannot be friends with yourself");
		await this.friendsService.sendRequest(req.userId, target);
	}

	@Post(":id/accept")
	async acceptFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const requester = await this.resolveTarget(id, req.userId, "Cannot be friends with yourself");
		await this.friendsService.acceptRequest(req.userId, requester);
	}

	@Delete(":id")
	async removeFriend( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.resolveTarget(id, req.userId, "Cannot unfriend yourself");
		await this.friendsService.removeFriend(req.userId, target);
	}

	@Post(":id/block")
	async blockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.resolveTarget(id, req.userId, "Cannot block yourself");
		await this.friendsService.blockUser(req.userId, target);
	}

	@Delete(":id/block")
	@HttpCode(204)
	async unblockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.resolveTarget(id, req.userId, "Cannot unblock yourself");
		await this.friendsService.unblockUser(req.userId, target);
	}

	//the user an :id in the URL points to: 400 if it's malformed or my own, 404 if nobody has it
	private async resolveTarget(id: string, me: UserId, selfMessage: string): Promise<UserId> {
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
}
