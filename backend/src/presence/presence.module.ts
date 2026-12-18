import { Module } from "@nestjs/common";
import { SocketAuthModule } from "../auth/socket-auth.module";
import { FriendsModule } from "../friends/friends.module";
import { GameEventsModule } from "../game/events";
import { PrismaModule } from "../prisma/prisma.module";
import { PresenceStateModule } from "./presence-state.module";
import { PresenceGateway } from "./presence.gateway";
import { PresenceService } from "./presence.service";

@Module({
  imports: [
    PrismaModule,
    SocketAuthModule,
    FriendsModule,
    GameEventsModule,
    PresenceStateModule,
  ],
  providers: [PresenceService, PresenceGateway],
})
export class PresenceModule {}
