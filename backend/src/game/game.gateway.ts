import { Logger } from "@nestjs/common";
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
import { lobbyRoomSchema, type LobbyRoomPayload } from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { GameService } from "./game.service";

@WebSocketGateway()
export class GameGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  private readonly logger = new Logger(GameGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(private readonly gameService: GameService) {}

  afterInit(server: Server): void {
    this.gameService.setServer(server);
  }

  handleConnection(client: Socket): void {
    this.logger.log(`Client connected: ${client.id}`);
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
}
