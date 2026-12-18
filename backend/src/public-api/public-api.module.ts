import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { FriendsModule } from "../friends/friends.module";
import { PrismaModule } from "../prisma/prisma.module";
import { UsersModule } from "../users/users.module";
import { ApiKeysModule } from "./api-keys.module";
import { PublicApiController } from "./public-api.controller";

// Shared by all five operations of one account. The Swagger text and the tests read it from here;
// the README's "Public API demo" section repeats the number.
export const PUBLIC_API_REQUESTS_PER_MINUTE = 60;

@Module({
  imports: [
    ApiKeysModule,
    FriendsModule,
    PrismaModule,
    UsersModule,
    ThrottlerModule.forRoot([{
      ttl: 60_000,
      limit: PUBLIC_API_REQUESTS_PER_MINUTE,
      // Share a single allowance across routes and key rotations for this owner.
      getTracker: req => req.userId,
      generateKey: (_context, tracker) => tracker,
    }]),
  ],
  controllers: [PublicApiController],
})
export class PublicApiModule {}
