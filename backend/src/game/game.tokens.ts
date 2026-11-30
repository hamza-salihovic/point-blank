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
