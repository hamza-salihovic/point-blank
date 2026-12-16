import bcrypt from "bcryptjs";
import { authUserSelect } from "../auth/auth.service";
import { basename } from "node:path";
import {
	BadRequestException, ConflictException, Injectable, Logger, UnauthorizedException
} from "@nestjs/common";
import { AVATAR_MAX_PIXELS, type AuthUser, type PublicUser, type UpdateProfilePayload } from "@pointblank/shared";
import { Prisma } from "../generated/prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { AvatarStorage } from "./avatar-storage";

export type AvatarUser = Pick<PublicUser, "id" | "username" | "avatarUrl">;

@Injectable()
export class UsersService {
	private readonly logger = new Logger(UsersService.name);

	constructor(
		private readonly prisma: PrismaService,
		private readonly avatars: AvatarStorage
	) {}

	async updateProfile(userId: string, profile: UpdateProfilePayload): Promise<AuthUser> {
		let email = profile.email;
		if (email !== undefined) {
			const user = await this.prisma.user.findUnique({
				where: { id: userId }, select: { email: true, passwordHash: true }
			});
			if (!user) throw new UnauthorizedException();
			if (email === user.email) {
				email = undefined;
			} else if (!profile.currentPassword || !await bcrypt.compare(profile.currentPassword, user.passwordHash)) {
				throw new BadRequestException("Enter your current password to change your email");
			}
		}
		try {
			return await this.prisma.user.update({
				where: { id: userId },
				data: { username: profile.username, email },
				select: authUserSelect
			});
		} catch (err) {
			if (err instanceof Prisma.PrismaClientKnownRequestError) {
				// The unique index decides, as in register
				if (err.code === "P2002") {
					throw new ConflictException("Username or email is already taken");
				}
				// A valid token for a deleted user is still a logged-out user
				if (err.code === "P2025") {
					throw new UnauthorizedException();
				}
			}
			throw err;
		}
	}

	async setAvatar(userId: string, content: Buffer): Promise<AvatarUser> {
		const file = await this.avatars.save(content);
		if (file === null) {
			throw new BadRequestException(
				`Upload a static PNG, JPG or WEBP with sides of 2–16384 pixels and at most ${AVATAR_MAX_PIXELS / 1_000_000} megapixels`
			);
		}

		let previous: string | null;
		let user: AvatarUser;
		try {
			[previous, user] = await this.prisma.$transaction(async (tx) => {
				// Locks the row, so parallel uploads each see, and then delete, the file before theirs
				const rows = await tx.$queryRaw<{ avatarUrl: string | null }[]>`
					SELECT "avatarUrl" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
				if (rows.length === 0) {
					throw new UnauthorizedException();
				}
				const updated = await tx.user.update({
					where: { id: userId },
					data: { avatarUrl: `/api/users/avatars/${file}` },
					select: { id: true, username: true, avatarUrl: true }
				});
				return [rows[0].avatarUrl, updated];
			});
		} catch (err) {
			await this.removeAvatar(file);
			throw err;
		}

		if (previous !== null) {
			await this.removeAvatar(basename(previous));
		}
		return user;
	}

	// A file that can't be deleted only wastes space, so it doesn't fail the request
	private async removeAvatar(file: string): Promise<void> {
		try {
			await this.avatars.remove(file);
		} catch (err) {
			this.logger.warn(`Could not delete the avatar ${file}: ${String(err)}`);
		}
	}
}
