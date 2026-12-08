import { Controller, Get, Post, Delete, Param, Req, UseGuards, HttpException } from "@nestjs/common";
import { FriendData, userIdSchema, UserId, PublicUser, publicUserSchema } from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FriendshipStatus } from "../generated/prisma/enums";

@Controller("friends")
@UseGuards(JwtAuthGuard)
export class FriendsController {

	constructor(private readonly prismaService: PrismaService) {}

	@Get()
	async getAllFriends(@Req() req: AuthedRequest): Promise<FriendData> {
		const friendData: FriendData = {
			friends: [],
			incoming: [],
			outgoing: [],
			blocked: []
		};

		const me = req.userId; //get userId from auth cookie

		const query = await this.prismaService.friendship.findMany({
			include: {requester: true, target: true},
			where: {OR: [{requesterId: me}, {targetId: me}]}
		});

		let userIsTarget: boolean;
		for (const entry of query) {
			//gather user data
			let user: PublicUser;
			if (entry.requester.id === me) {
				userIsTarget = false;
				user = publicUserSchema.parse({
					id: entry.target.id,
					username: entry.target.username,
					avatarUrl: entry.target.avatarUrl
				});
			}
			else {
				userIsTarget = true;
				user = publicUserSchema.parse({
					id: entry.requester.id,
					username: entry.requester.username,
					avatarUrl: entry.requester.avatarUrl
				});
			}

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
					if (userIsTarget === false) {
						friendData.blocked.push(user);
					}
					break;
				}
			}
		}

		return (friendData);
	};

	@Post(":id")
	async sendFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const me: UserId = req.userId;

		//verify target user id
		let userId: UserId;
		try {
			userId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		//refuse friendships to self
		if (userId === me) {
			throw new HttpException("Cannot be friends with yourself", 400);
		}

		//check if user exists
		const userQuery = await this.prismaService.user.findUnique({
			select: {id: true},
			where: {id: userId}
		});

		if (userQuery == null) {
			throw new HttpException("No such user \"" + userId + "\"", 404);
		}

		//check if friendship already present
		const friendshipQuery = await this.prismaService.friendship.findMany({
			select: {requesterId: true, targetId: true, status: true},
			where: {OR: [{requesterId: userId, targetId: me}, {requesterId: me, targetId: userId}]}
		});

		for (const entry of friendshipQuery) {
			//refuse if one ofthe users blocked the other
			if (entry.status === FriendshipStatus.BLOCKED) {
				throw new HttpException("User is in a blocking relationship.", 404);
			}
			if (entry.status === FriendshipStatus.PENDING) {
				//if a request in the same direction is already present: refuse.
				if (entry.requesterId === me) {
					throw new HttpException("Pending request already present", 409);
				}
				//If a request in the opposite direction is already present: accept it.
				const acceptQuery = await this.prismaService.friendship.update({
					select: {requesterId: true, targetId: true, status: true},
					where: {requesterId_targetId: {requesterId: userId, targetId: me}},
					data: {
						status: FriendshipStatus.ACCEPTED
					}
				});
				if (acceptQuery === null || !(acceptQuery.status === FriendshipStatus.ACCEPTED)) {
					throw new HttpException("Error accepting friendship", 500);
				}
				return;
			}
			throw new HttpException("Already friends with user", 409);
		}

		//create new pending friendship
		const createQuery = await this.prismaService.friendship.create({
			data: {
				requesterId: me,
				targetId: userId,
			}
		});
		if (createQuery == null) {
			throw new HttpException("Error creating friendship request", 500);
		}
	}

	@Post(":id/accept")
	async acceptFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const me: UserId = req.userId;

		//verify target user id
		let userId: UserId;
		try {
			userId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		//refuse friendships to self
		if (userId === me) {
			throw new HttpException("Cannot be friends with yourself", 400);
		}

		//check if user exists
		const userQuery = await this.prismaService.user.findUnique({
			select: {id: true},
			where: {id: userId}
		});

		if (userQuery == null) {
			throw new HttpException("No such user \"" + userId + "\"", 404);
		}

		//check if friendship exists
		const friendshipQuery = await this.prismaService.friendship.findUnique({
			select: {requesterId: true, targetId: true, status: true},
			where: {requesterId_targetId: {requesterId: userId, targetId: me}, status: FriendshipStatus.PENDING}
		});

		if (friendshipQuery === null) {
			throw new HttpException("No pending friend request between you and \"" + userId + "\"", 404);
		}
		
		//accept pending friendship
		const acceptQuery = await this.prismaService.friendship.update({
			select: {requesterId: true, targetId: true, status: true},
			where: {requesterId_targetId: {requesterId: userId, targetId: me}},
			data: {
				status: FriendshipStatus.ACCEPTED
			}
		});
		if (acceptQuery === null || !(acceptQuery.status === FriendshipStatus.ACCEPTED)) {
			throw new HttpException("Error accepting friendship", 500);
		}
	}

	@Delete(":id")
	async removeFriend( @Param("id") id: string, @Req() req: AuthedRequest): Promise<void> {
		const me: UserId = req.userId;

		//verify target user id
		let userId: UserId;
		try {
			userId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		//refuse friendships to self
		if (userId === me) {
			throw new HttpException("Cannot unfriend yourself", 400);
		}

		//check if user exists
		const userQuery = await this.prismaService.user.findUnique({
			select: {id: true},
			where: {id: userId}
		});
		
		if (userQuery == null) {
			throw new HttpException("No such user \"" + userId + "\"", 404);
		}

		//check if a relationship exists
		const checkQuery = await this.prismaService.friendship.findMany({
			where: {OR: [{requesterId: me, targetId: userId}, {requesterId: userId, targetId: me}], NOT: {status: FriendshipStatus.BLOCKED}}
		});

		if (checkQuery.length < 1) {
			throw new HttpException("User is not a friend", 404);
		}

		//delete friendships that aren't blocking relationships
		const deleteQuery = await this.prismaService.friendship.deleteMany({
			where: {OR: [{requesterId: me, targetId: userId}, {requesterId: userId, targetId: me}], NOT: {status: FriendshipStatus.BLOCKED}}
		});
		if (deleteQuery === null) {
			throw new HttpException("Error removing friendship(s)", 500)
		}
	}

	@Post(":id/block")
	async blockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const me: UserId = req.userId;

		//verify target user id
		let userId: UserId;
		try {
			userId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		//refuse friendships to self
		if (userId === me) {
			throw new HttpException("Cannot block yourself", 400);
		}

		//check if user exists
		const userQuery = await this.prismaService.user.findUnique({
			select: {id: true},
			where: {id: userId}
		});

		if (userQuery === null) {
			throw new HttpException("No such user \"" + userId + "\"", 404);
		}

		//check if blocking relationship already exists
		const friendshipQuery = await this.prismaService.friendship.findUnique({
			where: {requesterId_targetId: {requesterId: me, targetId: userId}, status: FriendshipStatus.BLOCKED}
		});
		if (friendshipQuery != null) {
			throw new HttpException("User is already blocked", 409);
		}

		//create blocking relationship with user
		const blockQuery = await this.prismaService.friendship.upsert({
			where: {requesterId_targetId: {requesterId: me, targetId: userId}},
			update: {status: FriendshipStatus.BLOCKED},
			create:{
				requesterId: me,
				targetId: userId,
				status: FriendshipStatus.BLOCKED
			}
		});
		if (blockQuery === null) {
			throw new HttpException("Error blocking user", 500);
		}

		//remove possible dangling friendship
		try {
			await this.prismaService.friendship.delete({
				where: {requesterId_targetId: {requesterId: userId, targetId: me}, status: {not: FriendshipStatus.BLOCKED}},
			})
		}
		catch (e) {
			void e;
		}
	}

	@Delete(":id/block")
	async unblockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const me: UserId = req.userId;

		//verify target user id
		let userId: UserId;
		try {
			userId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		//refuse friendships to self
		if (userId === me) {
			throw new HttpException("Cannot unblock yourself", 400);
		}

		//check if a blocking relationship exists
		const checkQuery = await this.prismaService.friendship.findUnique({
			where: {requesterId_targetId: {requesterId: me, targetId: userId}, status: FriendshipStatus.BLOCKED}
		});
		if (checkQuery === null) {
			throw new HttpException("User is not blocked", 204);
		}

		//unblock the user
		const unblockQuery = await this.prismaService.friendship.delete({
			where: {requesterId_targetId: {requesterId: me, targetId: userId}, status: FriendshipStatus.BLOCKED}
		});
		if (unblockQuery === null) {
			throw new HttpException("Error unblocking user", 500);
		}
	}
}