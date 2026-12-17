import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { ChatModule } from "./chat/chat.module";
import { FriendsModule } from "./friends/friends.module";
import { GameModule } from "./game/game.module";
import { HealthController } from "./health.controller";
import { PresenceModule } from "./presence/presence.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ApiKeysModule } from "./public-api/api-keys.module";
import { PublicApiModule } from "./public-api/public-api.module";
import { UsersModule } from "./users/users.module";
import { GameRecorderModule } from "./game/gameRecorder.module";
import { LeaderboardModule } from "./leaderboard/leaderboard.module";

@Module({
  imports: [
    PrismaModule,
    AuthModule,
    ApiKeysModule,
    PublicApiModule,
    UsersModule,
    GameModule,
    ChatModule,
    FriendsModule,
    PresenceModule,
    GameRecorderModule,
    LeaderboardModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
