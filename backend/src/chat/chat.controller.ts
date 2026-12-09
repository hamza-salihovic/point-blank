import { Controller, Get, Param, Query, Req, UseGuards } from "@nestjs/common";
import {
  chatHistoryQuerySchema,
  userIdSchema,
  type ChatConversation,
  type ChatHistoryQuery,
  type ChatMessagePayload,
} from "@pointblank/shared";
import { JwtAuthGuard, type AuthedRequest } from "../auth/jwt-auth.guard";
import { ZodBodyPipe } from "../common/pipes/zod-body.pipe";
import { ChatService } from "./chat.service";

// Only ever the session user's own conversations: the user id comes from the cookie
@Controller("chat")
@UseGuards(JwtAuthGuard)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get()
  conversations(@Req() req: AuthedRequest): Promise<ChatConversation[]> {
    return this.chat.conversations(req.userId);
  }

  // An unknown user id is an empty conversation, not a 404: the answer is the same either way
  @Get(":userId")
  history(
    @Req() req: AuthedRequest,
    @Param("userId", new ZodBodyPipe(userIdSchema)) userId: string,
    @Query(new ZodBodyPipe(chatHistoryQuerySchema)) query: ChatHistoryQuery,
  ): Promise<ChatMessagePayload[]> {
    return this.chat.history(req.userId, userId, query.before);
  }
}
