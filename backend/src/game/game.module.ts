import { Module } from "@nestjs/common";
import type { BotDifficulty } from "@pointblank/shared";
import { SocketAuthModule } from "../auth/socket-auth.module";
import { Bot, BotSession, type BotSessionHandlers } from "./ai";
import { RandomDealer } from "./engine";
import { GameEventsModule } from "./events";
import { GameGateway } from "./game.gateway";
import { GameService } from "./game.service";
import { BOT_FACTORY, DEALER_FACTORY } from "./game.tokens";
import { DEFAULT_MATCH_CLOCK, MATCH_CLOCK } from "./match-clock";

@Module({
  imports: [SocketAuthModule, GameEventsModule],
  providers: [
    GameGateway,
    GameService,
    { provide: DEALER_FACTORY, useValue: () => new RandomDealer() },
    {
      provide: BOT_FACTORY,
      useValue: (difficulty: BotDifficulty, handlers: BotSessionHandlers) =>
        new BotSession(new Bot(difficulty), handlers),
    },
    { provide: MATCH_CLOCK, useValue: DEFAULT_MATCH_CLOCK },
  ],
})
export class GameModule {}
