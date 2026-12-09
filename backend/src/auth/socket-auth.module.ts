import { Module } from "@nestjs/common";
import { SessionModule } from "./session.module";
import { SocketAuth } from "./socket-auth";

// The socket handshake check, without the database, for every gateway
@Module({
  imports: [SessionModule],
  providers: [SocketAuth],
  exports: [SocketAuth],
})
export class SocketAuthModule {}
