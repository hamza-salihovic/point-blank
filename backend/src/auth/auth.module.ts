import { FortyTwoController } from "./forty-two.controller";
import { FortyTwoService } from "./forty-two.service";
import { Module } from "@nestjs/common";
import { ThrottlerModule } from "@nestjs/throttler";
import { emailSchema } from "@pointblank/shared";
import { PrismaModule } from "../prisma/prisma.module";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { SessionModule } from "./session.module";

export const AUTH_IP_LIMIT = 15;
export const AUTH_EMAIL_LIMIT = 5;
export const AUTH_LIMIT_MESSAGE = "Too many attempts. Try again in a minute.";

@Module({
  imports: [
    PrismaModule,
    SessionModule,
    ThrottlerModule.forRoot({
      // The login and register forms show this message to the player.
      errorMessage: AUTH_LIMIT_MESSAGE,
      throttlers: [
        { name: "ip", ttl: 60_000, limit: AUTH_IP_LIMIT },
        {
          name: "email",
          ttl: 60_000,
          limit: AUTH_EMAIL_LIMIT,
          // Guards run before the body pipe. Invalid emails only count against the IP.
          skipIf: context => {
            const req = context.switchToHttp().getRequest();
            return !req.userId && !emailSchema.safeParse(req.body?.email).success;
          },
          getTracker: req => req.userId ?? emailSchema.parse(req.body.email),
          setHeaders: false,
        },
      ],
    }),
  ],
  controllers: [AuthController, FortyTwoController],
  providers: [FortyTwoService, AuthService, JwtAuthGuard],
  exports: [JwtAuthGuard, SessionModule],
})
export class AuthModule {}
