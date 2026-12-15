import { Module } from "@nestjs/common";
import { GameEventBus } from "./game-event-bus";
import { GAME_EVENTS } from "./game-events";

/**
 * The match lifecycle bus, a leaf with no dependencies: a module that needs match events
 * imports this, not `GameModule`. Inject `GAME_EVENTS` to subscribe; only `GameService`
 * publishes, through `GameEventBus`.
 */
@Module({
  providers: [GameEventBus, { provide: GAME_EVENTS, useExisting: GameEventBus }],
  exports: [GAME_EVENTS, GameEventBus],
})
export class GameEventsModule {}
