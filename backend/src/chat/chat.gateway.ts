import { Logger } from "@nestjs/common";
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import {
  chatErrorSchema,
  chatMessageSchema,
  chatSendSchema,
  type ChatMessagePayload,
  type ChatSendPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { SocketAuth } from "../auth/socket-auth";
import { getSocketUserId } from "../auth/socket-user";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { GATEWAY_OPTIONS } from "../common/socket-options";
import { ChatRefusal, ChatService } from "./chat.service";

// Every socket of a user, so a message reaches all of that user's tabs
export function userChannel(userId: string): string {
  return `user:${userId}`;
}

// Direct messages (#33), on the same Socket.IO server as the game
@WebSocketGateway(GATEWAY_OPTIONS)
export class ChatGateway implements OnGatewayInit, OnGatewayConnection {
  private readonly logger = new Logger(ChatGateway.name);

  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly chat: ChatService,
    private readonly socketAuth: SocketAuth,
  ) {}

  afterInit(server: Server): void {
    // The game gateway shares this server and installs the same check; it runs once
    this.socketAuth.install(server);
  }

  handleConnection(client: Socket): void {
    void client.join(userChannel(getSocketUserId(client)));
  }

  // Stored first, then delivered to every tab of both users; a refusal goes to the
  // sender only, as chat:error
  @SubscribeMessage("chat:send")
  async handleSend(
    @MessageBody(new ZodValidationPipe(chatSendSchema)) data: ChatSendPayload,
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    const senderId = getSocketUserId(client);
    let message: ChatMessagePayload;
    try {
      message = await this.chat.send(senderId, data);
    } catch (error) {
      if (error instanceof ChatRefusal) {
        client.emit("chat:error", chatErrorSchema.parse({ code: error.code, message: error.message }));
        return;
      }
      throw error;
    }

    this.server
      .to([userChannel(senderId), userChannel(data.recipientUserId)])
      .emit("chat:message", chatMessageSchema.parse(message));
    this.logger.debug(`Message ${message.id}: ${senderId} → ${data.recipientUserId}`);
  }
}
