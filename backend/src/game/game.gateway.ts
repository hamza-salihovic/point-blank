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
import {
  gameShootSchema,
  lobbyPlayBotSchema,
  lobbyRoomSchema,
  type GameShootPayload,
  type LobbyPlayBotPayload,
  type LobbyRoomPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { SocketAuth } from "../auth/socket-auth";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { GATEWAY_OPTIONS } from "../common/socket-options";
import { GameService } from "./game.service";
import { getPlayerId } from "./player-id";

@WebSocketGateway(GATEWAY_OPTIONS)
export class GameGateway
  implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit
{
  private readonly logger = new Logger(GameGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly gameService: GameService,
    private readonly socketAuth: SocketAuth,
  ) {}

  afterInit(server: Server): void {
    this.gameService.setServer(server);
    // The chat gateway shares this server and installs the same check; it runs once
    this.socketAuth.install(server);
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

  @SubscribeMessage("lobby:play_bot")
  handlePlayBot(
    @MessageBody(new ZodValidationPipe(lobbyPlayBotSchema)) data: LobbyPlayBotPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.playBot(client, data.difficulty);
  }

  @SubscribeMessage("game:shoot")
  handleShoot(
    @MessageBody(new ZodValidationPipe(gameShootSchema)) data: GameShootPayload,
    @ConnectedSocket() client: Socket,
  ): void {
    this.gameService.shoot(client, data);
  }
}
