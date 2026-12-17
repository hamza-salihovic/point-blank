import { Module } from "@nestjs/common";
import { CHAT_RATE_LIMIT } from "@pointblank/shared";
import { AuthModule } from "../auth/auth.module";
import { SocketAuthModule } from "../auth/socket-auth.module";
import { FriendsModule } from "../friends/friends.module";
import { GameEventsModule } from "../game/events";
import { PresenceStateModule } from "../presence/presence-state.module";
import { PrismaModule } from "../prisma/prisma.module";
import {
  CHAT_CLEANUP_INTERVAL_MS,
  ChatCleanup,
  DEFAULT_CHAT_CLEANUP_INTERVAL_MS,
} from "./chat-cleanup";
import { ChatRateLimiter, SEND_RATE_LIMIT } from "./chat-rate-limit";
import { ChatController } from "./chat.controller";
import { ChatGateway } from "./chat.gateway";
import { ChatService } from "./chat.service";
import { MatchNotifications } from "./match-notifications";

@Module({
  // AuthModule for JwtAuthGuard on the history endpoints, FriendsModule for the block check
  imports: [PrismaModule, AuthModule, SocketAuthModule, FriendsModule, PresenceStateModule, GameEventsModule],
  controllers: [ChatController],
  providers: [
    ChatService,
    ChatGateway,
    MatchNotifications,
    ChatRateLimiter,
    { provide: SEND_RATE_LIMIT, useValue: CHAT_RATE_LIMIT },
    ChatCleanup,
    { provide: CHAT_CLEANUP_INTERVAL_MS, useValue: DEFAULT_CHAT_CLEANUP_INTERVAL_MS },
  ],
})
export class ChatModule {}
