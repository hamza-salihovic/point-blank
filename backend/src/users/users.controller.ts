import { Controller, Get, Param, HttpException, UseGuards } from "@nestjs/common";
import { PublicUser, UserId, userIdSchema, MinimalUser} from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";

@Controller("users")
export class UsersController {

	constructor(private readonly prismaService: PrismaService) {}

	@Get()
	@UseGuards(JwtAuthGuard)
	async getAllUsers(): Promise<MinimalUser[]> {
		return await this.prismaService.user.findMany({
			select: { id: true, username: true },
      		orderBy: { username: "asc" },
		});
	}
	
	@Get(":id")
	@UseGuards(JwtAuthGuard)
	async getUserById( @Param("id") id: string): Promise<PublicUser | null> {
		let parsedId: UserId;
		try {
			parsedId = userIdSchema.parse(id);
		} catch {
			throw new HttpException("Malformatted user ID", 400);
		}

		const user: PublicUser|null = await this.prismaService.user.findUnique({
			select: {id: true, username: true, avatarUrl: true},
			where: {id: parsedId}
		});
		if (user === null) {
			throw new HttpException("Unknown user ID", 404);
		}
		return (user);
	}
}
