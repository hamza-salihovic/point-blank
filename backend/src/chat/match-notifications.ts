import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { isBotPlayer, type ChatSystemPayload } from "@pointblank/shared";
import { GAME_EVENTS, type GameEvents, type MatchInfo } from "../game/events";
import { ChatGateway } from "./chat.gateway";
import { ChatService } from "./chat.service";

@Injectable()
export class MatchNotifications implements OnModuleInit, OnModuleDestroy {
  private unsubscribe?: () => void;
  // Each running match's last write, resolving to the time its notification was stored at.
  // Kept until the result is stored, so a result that comes later still follows the start.
  private readonly pending = new Map<string, Promise<Date | undefined>>();

  constructor(
    @Inject(GAME_EVENTS) private readonly events: GameEvents,
    private readonly chat: ChatService,
    private readonly gateway: ChatGateway,
  ) {}

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe({
      matchStarted: ({ match }) =>
        this.notify(match, { type: "match_start", matchId: match.matchId }),
      matchEnded: ({ match, result }) =>
        this.notify(match, { type: "match_end", matchId: match.matchId, result }),
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.unsubscribe?.();
    await Promise.allSettled(this.pending.values());
  }

  // The bus doesn't await listeners. Even an immediate forfeit must follow its start, in
  // delivery and in history, which sorts by time: the result is stored after the start.
  private async notify(match: MatchInfo, system: ChatSystemPayload): Promise<void> {
    if (match.players.some(isBotPlayer)) return;
    const { matchId, players } = match;
    const previous = this.pending.get(matchId);
    const write = async (after?: Date) => {
      const message = await this.chat.matchNotification(players[0], players[1], system, after);
      if (message) this.gateway.deliver(message);
      return message ? new Date(message.createdAt) : after;
    };
    // The bus logs each failure. An earlier failure must not suppress the result.
    const next = previous ? previous.then(write, () => write()) : write();
    this.pending.set(matchId, next);
    try {
      await next;
    } finally {
      if (system.type === "match_end" && this.pending.get(matchId) === next) this.pending.delete(matchId);
    }
  }
}
