import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { UserId } from "@pointblank/shared";
import { FriendshipStatus } from "../generated/prisma/enums";

@Injectable()
export class FriendsService {

	constructor(private readonly prismaService: PrismaService) {}

	async isBlockedBetween(user: UserId, target: UserId): Promise<boolean> {
		if (user === target) {
			return (false);
		}

		const query = await this.prismaService.friendship.findMany({
			where: {OR: [{requesterId: user, targetId: target}, {requesterId: target, targetId: user}], status: FriendshipStatus.BLOCKED}
		});
		//query should be empty if no matching row has been found. 
		return (query.length !== 0);
	}
}