import {
	Logger, BadRequestException, Body, Controller, Get, Param, HttpException, NotFoundException, Patch, Post, Req, Res,
	UploadedFile, UseGuards, UseInterceptors, Query
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import {
	AuthUser, AVATAR_MAX_BYTES, PublicUser, UserId, userIdSchema, MinimalUser, UpdateProfilePayload, updateProfileSchema, UrlQuery
} from "@pointblank/shared"
import { PrismaService } from "../prisma/prisma.service";
import { AuthedRequest, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { AvatarLimit } from "./avatar-limit";
import { AvatarStorage } from "./avatar-storage";
import { type AvatarUser, UsersService } from "./users.service";
import { z} from "zod"

@Controller("users")
@UseGuards(JwtAuthGuard)
export class UsersController {
	private readonly logger = new Logger(UsersController.name);

	constructor(
		private readonly prismaService: PrismaService,
		private readonly users: UsersService,
		private readonly avatars: AvatarStorage
	) {}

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
	
	@Patch("me")
	updateProfile(
		@Req() req: AuthedRequest,
		@Body(new ZodBodyPipe(updateProfileSchema)) body: UpdateProfilePayload
	): Promise<AuthUser> {
		return this.users.updateProfile(req.userId, body);
	}

	@Post("me/avatar")
	@UseInterceptors(AvatarLimit, FileInterceptor("avatar", {
		limits: { fileSize: AVATAR_MAX_BYTES, files: 1, fields: 0, parts: 1 }
	}))
	uploadAvatar(
		@Req() req: AuthedRequest,
		@UploadedFile() file: { buffer: Buffer } | undefined
	): Promise<AvatarUser> {
		if (file === undefined) {
			throw new BadRequestException("Send the image in the form field \"avatar\"");
		}
		return this.users.setAvatar(req.userId, file.buffer);
	}

	@Get("avatars/:file")
	async getAvatar(@Param("file") file: string, @Res() res: Response): Promise<void> {
		if (!this.avatars.isFileName(file)) {
			throw new NotFoundException();
		}
		await new Promise<void>((resolve, reject) => {
			res.sendFile(file, {
				root: this.avatars.dir,
				headers: {
					// Private: a shared cache would serve the image without a session
					"Cache-Control": "private, max-age=31536000, immutable",
					"X-Content-Type-Options": "nosniff"
				}
			}, (err) => {
				// Once the headers are out, an error only means the browser went away
				if (err && !res.headersSent) {
					res.setHeader("Cache-Control", "no-store");
					const error = err as NodeJS.ErrnoException & { status?: number };
					if (error.code === "ENOENT") {
						reject(new NotFoundException());
					} else {
						this.logger.warn(`Avatar read failed for ${file}: ${error.message}`);
						reject(new HttpException("Cannot serve avatar", error.status === 416 ? 416 : 500));
					}
				} else {
					resolve();
				}
			});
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
