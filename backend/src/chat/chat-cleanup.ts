import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { CHAT_RETENTION_DAYS } from "@pointblank/shared";
import { PrismaService } from "../prisma/prisma.service";

// How often the cleanup runs. Injected, like the game's timings.
export const CHAT_CLEANUP_INTERVAL_MS = Symbol("CHAT_CLEANUP_INTERVAL_MS");
export const DEFAULT_CHAT_CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;

const DAY_MS = 24 * 60 * 60 * 1_000;

// Deletes messages older than CHAT_RETENTION_DAYS: once at startup, then every interval.
// One backend process, so no lock; a message lives at most one interval past the limit.
// Startup doesn't wait for a run, shutdown does: the app never closes the database under it.
@Injectable()
export class ChatCleanup implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ChatCleanup.name);
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CHAT_CLEANUP_INTERVAL_MS) private readonly intervalMs: number,
  ) {}

  onApplicationBootstrap(): void {
    this.run();
    // unref: a pending cleanup never keeps the process (or a test run) alive
    this.timer = setInterval(() => this.run(), this.intervalMs).unref();
  }

  async onModuleDestroy(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }

  // Returns how many messages were deleted
  async purgeExpired(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - CHAT_RETENTION_DAYS * DAY_MS);
    const { count } = await this.prisma.chatMessage.deleteMany({
      where: { createdAt: { lt: cutoff } },
    });
    return count;
  }

  private run(): void {
    this.running = this.runOnce();
  }

  // A failed run is logged, not thrown: the next interval tries again
  private async runOnce(): Promise<void> {
    try {
      const count = await this.purgeExpired();
      if (count > 0) {
        this.logger.log(`Deleted ${count} chat messages older than ${CHAT_RETENTION_DAYS} days`);
      }
    } catch (error) {
      this.logger.error("Chat cleanup failed", error instanceof Error ? error.stack : error);
    }
  }
}
