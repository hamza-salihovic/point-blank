import { Injectable } from "@nestjs/common";
import {
  CHAT_CONVERSATION_CAP,
  CHAT_HISTORY_PAGE_SIZE,
  type ChatConversation,
  type ChatErrorCode,
  type ChatMessagePayload,
  type ChatSendPayload,
} from "@pointblank/shared";
import { FriendsService } from "../friends/friends.service";
import type { Prisma } from "../generated/prisma/client";
import { toPublicUser } from "../presence/presence-policy";
import { PresenceStore } from "../presence/presence-store";
import { PrismaService } from "../prisma/prisma.service";
import { ChatRateLimiter } from "./chat-rate-limit";

// A chat:send that is not allowed. The gateway turns it into chat:error for the sender.
export class ChatRefusal extends Error {
  constructor(
    readonly code: ChatErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ChatRefusal";
  }
}

type MessageRow = {
  id: string;
  senderId: string;
  recipientId: string;
  content: string;
  createdAt: Date;
};

function toPayload(row: MessageRow): ChatMessagePayload {
  return {
    id: row.id,
    senderUserId: row.senderId,
    recipientUserId: row.recipientId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  };
}

// Both directions of the conversation between two users
function between(userId: string, otherUserId: string) {
  return {
    OR: [
      { senderId: userId, recipientId: otherUserId },
      { senderId: otherUserId, recipientId: userId },
    ],
  };
}

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly friends: FriendsService,
    private readonly limiter: ChatRateLimiter,
    private readonly presenceStore: PresenceStore,
  ) {}

  // Stores the message and returns it as delivered; throws ChatRefusal, storing nothing,
  // when the sender may not send it
  async send(senderId: string, { recipientUserId, content }: ChatSendPayload): Promise<ChatMessagePayload> {
    // First, so that a flood of sends that would be refused anyway doesn't reach the database
    if (!this.limiter.tryAcquire(senderId)) {
      throw new ChatRefusal("RATE_LIMITED", "You're sending messages too fast");
    }
    if (recipientUserId === senderId) {
      throw new ChatRefusal("SELF_MESSAGE", "You can't message yourself");
    }
    const recipient = await this.prisma.user.findUnique({
      select: { id: true },
      where: { id: recipientUserId },
    });
    if (!recipient) {
      throw new ChatRefusal("RECIPIENT_NOT_FOUND", "That user doesn't exist");
    }
    if (await this.friends.isBlockedBetween(senderId, recipientUserId)) {
      throw new ChatRefusal("BLOCKED", "You can't message this user");
    }

    // The conversation keeps its newest CHAT_CONVERSATION_CAP messages: the new one goes
    // in and whatever falls off the end goes out, together
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: { senderId, recipientId: recipientUserId, content },
      });
      const overflow = await tx.chatMessage.findMany({
        select: { id: true },
        where: between(senderId, recipientUserId),
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: CHAT_CONVERSATION_CAP,
      });
      if (overflow.length > 0) {
        await tx.chatMessage.deleteMany({ where: { id: { in: overflow.map((m) => m.id) } } });
      }
      return created;
    });
    return toPayload(row);
  }

  // One page of the conversation between me and another user, newest first. `before` is a
  // message of this conversation; the page then holds the messages older than it.
  // A block doesn't hide what was already said.
  // A `before` that isn't (or is no longer) a message of this conversation gives an empty
  // page: the cap and the cleanup delete the oldest messages first, so once the cursor is
  // gone, so is everything older than it.
  async history(me: string, otherUserId: string, before?: string): Promise<ChatMessagePayload[]> {
    const where: Prisma.ChatMessageWhereInput[] = [between(me, otherUserId)];
    if (before) {
      const cursor = await this.prisma.chatMessage.findFirst({
        select: { id: true, createdAt: true },
        where: { id: before, ...between(me, otherUserId) },
      });
      if (!cursor) {
        return [];
      }
      // Messages can share a timestamp, so the id breaks the tie, as in orderBy
      where.push({
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      });
    }

    const rows = await this.prisma.chatMessage.findMany({
      where: { AND: where },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: CHAT_HISTORY_PAGE_SIZE,
    });
    return rows.map(toPayload);
  }

  // Everyone I have exchanged messages with, friends or not, with the last message,
  // the most recent conversation first
  async conversations(me: string): Promise<ChatConversation[]> {
    const latest = await this.prisma.$queryRaw<(MessageRow & { partnerId: string })[]>`
      SELECT DISTINCT ON ("partnerId") "id", "senderId", "recipientId", "content", "createdAt", "partnerId"
      FROM (
        SELECT *, CASE WHEN "senderId" = ${me} THEN "recipientId" ELSE "senderId" END AS "partnerId"
        FROM "ChatMessage"
        WHERE "senderId" = ${me} OR "recipientId" = ${me}
      ) AS mine
      ORDER BY "partnerId", "createdAt" DESC, "id" DESC
    `;
    if (latest.length === 0) {
      return [];
    }

    const partnerIds = latest.map((row) => row.partnerId);
    const [partners, blockedIds] = await Promise.all([
      this.prisma.user.findMany({
        select: {
          id: true,
          username: true,
          avatarUrl: true,
          lastOnline: true,
        },
        where: { id: { in: partnerIds } },
      }),
      this.friends.getBlockedPeerIds(me, partnerIds),
    ]);
    const partnerById = new Map(partners.map((user) => [user.id, user]));

    return latest
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (b.id < a.id ? -1 : 1))
      .flatMap((row) => {
        const partner = partnerById.get(row.partnerId);
        // A partner deleted in between takes their messages along (onDelete: Cascade)
        if (!partner) {
          return [];
        }
        return [
          {
            partner: toPublicUser(
              partner,
              this.presenceStore.getStatus(partner.id),
              blockedIds.has(partner.id),
            ),
            lastMessage: toPayload(row),
          },
        ];
      });
  }
}
