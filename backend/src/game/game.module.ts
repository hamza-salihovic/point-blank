import { Module } from "@nestjs/common";
import { SessionModule } from "../auth/session.module";
import { RandomDealer } from "./engine";
import { GameGateway } from "./game.gateway";
import { GameService } from "./game.service";
import { DEALER_FACTORY } from "./game.tokens";
import { DEFAULT_RECONNECT_GRACE_MS, RECONNECT_GRACE_MS } from "./reconnect-grace";

@Module({
  imports: [SessionModule],
  providers: [
    GameGateway,
    GameService,
    { provide: DEALER_FACTORY, useValue: () => new RandomDealer() },
    { provide: RECONNECT_GRACE_MS, useValue: DEFAULT_RECONNECT_GRACE_MS },
  ],
})
export class GameModule {}
