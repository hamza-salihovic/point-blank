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
  chatReadSchema,
  chatReceiptSchema,
  chatSendSchema,
  chatTypingNoticeSchema,
  chatTypingSchema,
  type ChatMessagePayload,
  type ChatReadPayload,
  type ChatSendPayload,
  type ChatTypingPayload,
} from "@pointblank/shared";
import { Server, Socket } from "socket.io";
import { SocketAuth } from "../auth/socket-auth";
import { getSocketUserId, userChannel } from "../auth/socket-user";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { GATEWAY_OPTIONS } from "../common/socket-options";
import { ChatRefusal, ChatService } from "./chat.service";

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

    this.deliver(message);
  }

  deliver(message: ChatMessagePayload): void {
    this.server
      .to([userChannel(message.senderUserId), userChannel(message.recipientUserId)])
      .emit("chat:message", chatMessageSchema.parse(message));
    this.logger.debug(`Message ${message.id}: ${message.senderUserId} → ${message.recipientUserId}`);
  }

  @SubscribeMessage("chat:typing")
  async handleTyping(
    @MessageBody(new ZodValidationPipe(chatTypingSchema)) data: ChatTypingPayload,
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    const senderUserId = getSocketUserId(client);
    if (await this.chat.mayNotifyTyping(senderUserId, data.recipientUserId)) {
      this.server.to(userChannel(data.recipientUserId)).volatile
        .emit("chat:typing", chatTypingNoticeSchema.parse({ senderUserId }));
    }
  }

  @SubscribeMessage("chat:read")
  async handleRead(
    @MessageBody(new ZodValidationPipe(chatReadSchema)) data: ChatReadPayload,
    @ConnectedSocket() client: Socket,
  ): Promise<void> {
    const receipt = await this.chat.markRead(getSocketUserId(client), data);
    if (receipt) {
      this.server.to([userChannel(receipt.senderUserId), userChannel(receipt.recipientUserId)])
        .emit("chat:read", chatReceiptSchema.parse(receipt));
    }
  }
}
