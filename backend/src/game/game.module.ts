import { Module } from "@nestjs/common";
import { SessionModule } from "../auth/session.module";
import { MATCH_ENGINE } from "./match-engine";
import { DEFAULT_RECONNECT_GRACE_MS, RECONNECT_GRACE_MS } from "./reconnect-grace";
import { DEFAULT_ROUND_BREAK_MS, ROUND_BREAK_MS } from "./round-break";
import { StubMatchEngine } from "./stub-match-engine";
import { GameGateway } from "./game.gateway";
import { GameService } from "./game.service";

@Module({
  imports: [SessionModule],
  providers: [
    GameGateway,
    GameService,
    // #18: swap StubMatchEngine for the real engine here.
    // A factory, not useClass: the stub's Dealer parameter is an interface Nest can't inject
    { provide: MATCH_ENGINE, useFactory: () => new StubMatchEngine() },
    { provide: ROUND_BREAK_MS, useValue: DEFAULT_ROUND_BREAK_MS },
    { provide: RECONNECT_GRACE_MS, useValue: DEFAULT_RECONNECT_GRACE_MS },
  ],
})
export class GameModule {}
