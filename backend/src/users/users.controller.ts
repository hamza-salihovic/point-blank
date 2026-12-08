import { Controller, Get, Param, HttpException, UseGuards, Query } from "@nestjs/common";
import { PublicUser, UserId, userIdSchema, MinimalUser, UrlQuery } from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { z} from "zod"

@Controller("users")
@UseGuards(JwtAuthGuard)
export class UsersController {

	constructor(private readonly prismaService: PrismaService) {}

	@Get()
	async getAllUsers(@Query() query: UrlQuery): Promise<MinimalUser[]> {
		if (!("search" in query)) {
			throw new HttpException("Need search string", 400);
		}


		let search: string;
		try {
			search = z.string().parse(query["search"]).toLowerCase();
		}
		catch {
			throw new HttpException("Search input must be a string", 400);
		}


		if (search.length < 1) {
			throw new HttpException("Emtpy search key", 400);
		}

		return await this.prismaService.user.findMany({
			select: { id: true, username: true },
			where: {username: {contains: search}},
			orderBy: { username: "asc" },
			take: 10
		});
	}
	
	@Get(":id")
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
