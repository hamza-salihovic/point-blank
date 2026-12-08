import { Module } from "@nestjs/common";
import { FriendsController } from "./friends.controller";
import { PrismaModule } from "../prisma/prisma.module";
import { AuthModule } from "../auth/auth.module"
import { FriendsService } from "./friends.service";

@Module({
	imports: [
		PrismaModule,
		AuthModule
	],
	controllers: [FriendsController],
	providers: [FriendsService],
	exports: [FriendsService]
})
export class FriendsModule {}
