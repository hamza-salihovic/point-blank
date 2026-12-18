import { Injectable } from "@nestjs/common";
import {
  CHAT_CONVERSATION_CAP,
  CHAT_HISTORY_PAGE_SIZE,
  chatSystemSchema,
  type ChatConversation,
  type ChatErrorCode,
  type ChatMessagePayload,
  type ChatReadPayload,
  type ChatReceiptPayload,
  type ChatSendPayload,
  type ChatSystemPayload,
} from "@pointblank/shared";
import { FriendsService } from "../friends/friends.service";
import { Prisma, type ChatMessage } from "../generated/prisma/client";
import { toPublicUser } from "../presence/presence-policy";
import { PresenceStore } from "../presence/presence-store";
import { PrismaService } from "../prisma/prisma.service";
import { ChatRateLimiter, READ_RATE_LIMIT, TYPING_RATE_LIMIT } from "./chat-rate-limit";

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

function toPayload(row: ChatMessage): ChatMessagePayload {
  return {
    id: row.id,
    senderUserId: row.senderId,
    recipientUserId: row.recipientId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    ...(row.system !== null && { system: chatSystemSchema.parse(row.system) }),
    ...(row.readAt && { readAt: row.readAt.toISOString() }),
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
  // Typing and read events are best effort. Neither can exhaust the DM budget.
  private readonly typingLimit = new ChatRateLimiter(TYPING_RATE_LIMIT);
  private readonly readLimit = new ChatRateLimiter(READ_RATE_LIMIT);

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

    return this.store(senderId, recipientUserId, content);
  }

  async mayNotifyTyping(senderId: string, recipientId: string): Promise<boolean> {
    if (senderId === recipientId || !this.typingLimit.tryAcquire(senderId)) return false;
    return !(await this.friends.isBlockedBetween(senderId, recipientId));
  }

  async markRead(
    recipientId: string,
    { senderUserId, messageIds }: ChatReadPayload,
  ): Promise<ChatReceiptPayload | undefined> {
    if (senderUserId === recipientId || !this.readLimit.tryAcquire(recipientId)) return;
    if (await this.friends.isBlockedBetween(senderUserId, recipientId)) return;
    // A concurrent tab can only acknowledge the same DM once. Never confirm foreign IDs.
    const readAt = new Date();
    const changed = await this.prisma.chatMessage.updateManyAndReturn({
      where: {
        id: { in: messageIds },
        senderId: senderUserId,
        recipientId,
        system: { equals: Prisma.DbNull },
        readAt: null,
      },
      data: { readAt },
      select: { id: true },
    });
    if (changed.length === 0) return;
    return {
      senderUserId,
      recipientUserId: recipientId,
      messageIds: changed.map(({ id }) => id),
      readAt: readAt.toISOString(),
    };
  }

  // `after` is when the match's previous notification was stored. This one gets a later
  // time even in the same millisecond, where the id alone would order them at random.
  async matchNotification(
    first: string,
    second: string,
    system: ChatSystemPayload,
    after?: Date,
  ): Promise<ChatMessagePayload | undefined> {
    if (await this.friends.isBlockedBetween(first, second)) return;
    const content = system.type === "match_start" ? "Match started" : "Match ended";
    const createdAt = after && new Date(Math.max(Date.now(), after.getTime() + 1));
    return this.store(first, second, content, system, createdAt);
  }

  private async store(
    senderId: string,
    recipientUserId: string,
    content: string,
    system?: ChatSystemPayload,
    createdAt?: Date,
  ): Promise<ChatMessagePayload> {
    // The conversation keeps its newest CHAT_CONVERSATION_CAP messages: the new one goes
    // in and whatever falls off the end goes out, together
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.chatMessage.create({
        data: { senderId, recipientId: recipientUserId, content, system, createdAt },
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
    const latest = await this.prisma.$queryRaw<(ChatMessage & { partnerId: string })[]>`
      SELECT DISTINCT ON ("partnerId") *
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
