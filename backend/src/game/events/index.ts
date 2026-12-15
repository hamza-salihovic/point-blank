/**
 * @file Public entry point for the game events: consumers inject `GAME_EVENTS`, only
 * `GameService` publishes through `GameEventBus`. Everything else in this folder is internal.
 */
export { GameEventBus, type GameEventEntry } from "./game-event-bus";
export {
  GAME_EVENTS,
  type GameEventHandler,
  type GameEventListener,
  type GameEventMap,
  type GameEventName,
  type GameEvents,
  type MatchEndedEvent,
  type MatchInfo,
  type MatchStartedEvent,
  type MatchUpdatesEvent,
} from "./game-events";
export { GameEventsModule } from "./game-events.module";
