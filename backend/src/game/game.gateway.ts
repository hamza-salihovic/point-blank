import { Logger } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import {
  gameShootSchema,
  lobbyRoomSchema,
  type GameShootPayload,
  type LobbyRoomPayload,
} from "@pointblank/shared";
import { parseCookie } from "cookie";
import { Server, Socket } from "socket.io";
import { AUTH_COOKIE } from "../auth/auth-cookie";
import { userIdFromToken } from "../auth/session";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { GameService } from "./game.service";
import { getPlayerId, setPlayerId } from "./player-id";

@WebSocketGateway()
export class GameGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  private readonly logger = new Logger(GameGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly gameService: GameService,
    private readonly jwt: JwtService,
  ) {}

  afterInit(server: Server): void {
    this.gameService.setServer(server);

    // Runs before the connection is accepted, so a client without a session
    // only ever sees connect_error and never reaches a handler
    server.use((client, next) => {
      const cookies = parseCookie(client.handshake.headers.cookie ?? "");
      void userIdFromToken(this.jwt, cookies[AUTH_COOKIE]).then((userId) => {
        if (!userId) {
          next(new Error("Unauthorized"));
          return;
        }
        setPlayerId(client, userId);
        next();
      });
    });
  }

  handleConnection(client: Socket): void {
    this.logger.log(
      `Client connected: ${client.id} (player ${getPlayerId(client)})`,
    );
    this.gameService.handleConnection(client);
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(`Client disconnected: ${client.id}`);
    this.gameService.handleDisconnect(client);
  }

  @SubscribeMessage("lobby:create_room")
  handleCreateRoom(
    @MessageBody(new ZodValidationPipe(lobbyRoomSchema)) data: LobbyRoomPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.createRoom(client, data.roomId);
  }

  @SubscribeMessage("lobby:join_room")
  handleJoinRoom(
    @MessageBody(new ZodValidationPipe(lobbyRoomSchema)) data: LobbyRoomPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.joinRoom(client, data.roomId);
  }

  @SubscribeMessage("lobby:leave_room")
  handleLeaveRoom(
    @MessageBody(new ZodValidationPipe(lobbyRoomSchema)) data: LobbyRoomPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.leaveRoom(client, data.roomId);
  }

  @SubscribeMessage("game:shoot")
  handleShoot(
    @MessageBody(new ZodValidationPipe(gameShootSchema)) data: GameShootPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.shoot(client, data);
  }
}
