import type { BotDifficulty } from "@pointblank/shared";
import type { BotSession, BotSessionHandlers } from "./ai";
import type { Dealer } from "./engine";

/**
 * NestJS DI token for creating a fresh `Dealer` per match.
 *
 * Production provides `() => new RandomDealer()` in `GameModule` so every match generates its own
 * seed inside the engine/dealer. Gateway tests override this token via `overrideProvider(DEALER_FACTORY)`
 * to supply deterministic scripted or failing dealers without sharing mutable state across matches.
 */
export const DEALER_FACTORY = Symbol("DEALER_FACTORY");
export type DealerFactory = () => Dealer;

/**
 * NestJS DI token for creating a fresh `BotSession` per single-player match.
 *
 * Production provides `(difficulty, handlers) => new BotSession(new Bot(difficulty), handlers)`
 * in `GameModule` (using the default pacing delay). Gateway tests can override this token to inject
 * deterministic bots, custom delays (e.g. `() => 0`), or failing bots.
 */
export const BOT_FACTORY = Symbol("BOT_FACTORY");
export type BotFactory = (
  difficulty: BotDifficulty,
  handlers: BotSessionHandlers,
) => BotSession;
