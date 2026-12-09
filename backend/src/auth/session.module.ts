import { Module } from "@nestjs/common";
import { JwtModule } from "@nestjs/jwt";
import { AUTH_TTL_SECONDS } from "./auth-cookie";

// The session JWT config on its own, without the database, so SocketAuthModule can
// check the socket handshake without pulling in PrismaModule (GameModule has no database)
@Module({
  imports: [
    // Factory, because this file is imported before main.ts loads .env
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret) {
          throw new Error("JWT_SECRET is not set");
        }
        return { secret, signOptions: { expiresIn: AUTH_TTL_SECONDS } };
      },
    }),
  ],
  exports: [JwtModule],
})
export class SessionModule {}
