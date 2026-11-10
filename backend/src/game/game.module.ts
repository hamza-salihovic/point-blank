import { Module } from "@nestjs/common";
import { SessionModule } from "../auth/session.module";
import { MATCH_ENGINE } from "./match-engine";
import { StubMatchEngine } from "./stub-match-engine";
import { GameGateway } from "./game.gateway";
import { GameService } from "./game.service";

@Module({
  imports: [SessionModule],
  providers: [
    GameGateway,
    GameService,
    // #18: swap StubMatchEngine for the real engine here
    { provide: MATCH_ENGINE, useClass: StubMatchEngine },
  ],
})
export class GameModule {}
