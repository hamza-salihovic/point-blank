import { Module } from "@nestjs/common"
import { LeaderboardController } from "./leaderboard.controller";
import { AuthModule } from "../auth/auth.module"
import { PrismaModule } from "../prisma/prisma.module";


@Module({
	imports: [
		AuthModule,
		PrismaModule
	],
	controllers : [
		LeaderboardController
	],
	providers: []
})
export class LeaderboardModule {}