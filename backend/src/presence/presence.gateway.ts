import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  WebSocketGateway,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { SocketAuth } from "../auth/socket-auth";
import { getSocketUserId, userChannel } from "../auth/socket-user";
import { GATEWAY_OPTIONS } from "../common/socket-options";
import { PresenceService } from "./presence.service";

// Shares the same Socket.IO server as GameGateway and ChatGateway.
@WebSocketGateway(GATEWAY_OPTIONS)
export class PresenceGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  constructor(
    private readonly presence: PresenceService,
    private readonly socketAuth: SocketAuth,
  ) {}

  afterInit(server: Server): void {
    this.presence.setServer(server);
    this.socketAuth.install(server);
  }

  handleConnection(client: Socket): void {
    const userId = getSocketUserId(client);
    // Idempotent with ChatGateway: guarantees this socket is in userChannel regardless of gateway order.
    void client.join(userChannel(userId));
    this.presence.handleConnection(userId, client.id);
  }

  handleDisconnect(client: Socket): void {
    this.presence.handleDisconnect(getSocketUserId(client), client.id);
  }
}
