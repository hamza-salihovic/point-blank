import { Module } from "@nestjs/common";
import { AVATAR_DIR, AvatarStorage } from "./avatar-storage";
import { UsersController } from "./users.controller";
import { UsersService } from "./users.service";
import { PrismaModule } from "../prisma/prisma.module";
import { AuthModule } from "../auth/auth.module"
import { FriendsModule } from "../friends/friends.module";
import { PresenceStateModule } from "../presence/presence-state.module";

@Module({
	imports: [
		PrismaModule,
		AuthModule,
		FriendsModule,
		PresenceStateModule
	],
	controllers: [UsersController],
	exports: [UsersService],
	providers: [
		UsersService,
		AvatarStorage,
		// The avatars volume in docker-compose.yml
		{ provide: AVATAR_DIR, useValue: "/avatars" }
	]
})
export class UsersModule {}
