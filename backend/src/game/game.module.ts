import { Module } from "@nestjs/common";
import type { BotDifficulty } from "@pointblank/shared";
import { SocketAuthModule } from "../auth/socket-auth.module";
import { Bot, BotSession, type BotSessionHandlers } from "./ai";
import { RandomDealer } from "./engine";
import { GameGateway } from "./game.gateway";
import { GameService } from "./game.service";
import { BOT_FACTORY, DEALER_FACTORY } from "./game.tokens";
import { DEFAULT_RECONNECT_GRACE_MS, RECONNECT_GRACE_MS } from "./reconnect-grace";

@Module({
  imports: [SocketAuthModule],
  providers: [
    GameGateway,
    GameService,
    { provide: DEALER_FACTORY, useValue: () => new RandomDealer() },
    {
      provide: BOT_FACTORY,
      useValue: (difficulty: BotDifficulty, handlers: BotSessionHandlers) =>
        new BotSession(new Bot(difficulty), handlers),
    },
    { provide: RECONNECT_GRACE_MS, useValue: DEFAULT_RECONNECT_GRACE_MS },
  ],
})
export class GameModule {}
