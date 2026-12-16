import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { ChatModule } from "./chat/chat.module";
import { DevController } from "./dev.controller";
import { FriendsModule } from "./friends/friends.module";
import { GameModule } from "./game/game.module";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { UsersModule } from "./users/users.module";
import { GameRecorderModule } from "./game/gameRecorder.module";

const devControllers =
  process.env.NODE_ENV === "production" ? [] : [DevController];

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    UsersModule,
    GameModule,
    ChatModule,
    FriendsModule,
	GameRecorderModule
  ],
  controllers: [HealthController, ...devControllers],
})
export class AppModule {}
