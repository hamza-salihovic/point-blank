import { Injectable } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { parseCookie } from "cookie";
import type { Server } from "socket.io";
import { AUTH_COOKIE } from "./auth-cookie";
import { userIdFromToken } from "./session";
import { setSocketUserId } from "./socket-user";

// Servers that already check the handshake. Gateways on the same port and path share one
// Socket.IO server, and each gateway installs from its afterInit, so this keeps it to one
// check per connection. Module-level, so it holds even with two instances of SocketAuth.
const installed = new WeakSet<Server>();

@Injectable()
export class SocketAuth {
  constructor(private readonly jwt: JwtService) {}

  // Runs before a connection is accepted: a client without a valid session cookie only
  // ever sees connect_error "Unauthorized" and never reaches a handler
  install(server: Server): void {
    if (installed.has(server)) {
      return;
    }
    installed.add(server);

    server.use((client, next) => {
      const cookies = parseCookie(client.handshake.headers.cookie ?? "");
      void userIdFromToken(this.jwt, cookies[AUTH_COOKIE]).then((userId) => {
        if (!userId) {
          next(new Error("Unauthorized"));
          return;
        }
        setSocketUserId(client, userId);
        next();
      });
    });
  }
}
