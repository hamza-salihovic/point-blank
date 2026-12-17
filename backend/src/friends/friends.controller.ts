import { Controller, Get, Post, Delete, Param, Req, UseGuards, HttpCode } from "@nestjs/common";
import { FriendData } from "@pointblank/shared"
import { AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { FriendsService } from "./friends.service";

@Controller("friends")
@UseGuards(JwtAuthGuard)
export class FriendsController {

	constructor(
		private readonly friendsService: FriendsService,
	) {}

	@Get()
	async getAllFriends(@Req() req: AuthedRequest): Promise<FriendData> {
		return (this.friendsService.list(req.userId));
	}

	@Post(":id")
	async sendFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.friendsService.resolveTarget(id, req.userId, "Cannot be friends with yourself");
		await this.friendsService.sendRequest(req.userId, target);
	}

	@Post(":id/accept")
	async acceptFriendRequest( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const requester = await this.friendsService.resolveTarget(id, req.userId, "Cannot be friends with yourself");
		await this.friendsService.acceptRequest(req.userId, requester);
	}

	@Delete(":id")
	async removeFriend( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.friendsService.resolveTarget(id, req.userId, "Cannot unfriend yourself");
		await this.friendsService.removeFriend(req.userId, target);
	}

	@Post(":id/block")
	async blockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.friendsService.resolveTarget(id, req.userId, "Cannot block yourself");
		await this.friendsService.blockUser(req.userId, target);
	}

	@Delete(":id/block")
	@HttpCode(204)
	async unblockUser( @Param("id") id: string, @Req() req: AuthedRequest ): Promise<void> {
		const target = await this.friendsService.resolveTarget(id, req.userId, "Cannot unblock yourself");
		await this.friendsService.unblockUser(req.userId, target);
	}
}
