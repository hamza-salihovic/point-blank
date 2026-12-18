/**
 * @file Public entry point for trusted backend callers of the game engine.
 * Everything else in this folder is internal.
 */

export { DEFAULT_MATCH_CONFIG, MAX_SHELLS_LIMIT } from "./config";
export {
	RandomDealer,
	type Dealer,
	type LoadoutMode,
	type RandomDealerOptions,
} from "./dealer";
export { GameEngineError } from "./errors";
export { GameEngine } from "./game-engine";
export { MAX_SEED, MIN_SEED, randomSeed } from "./prng";
export type * from "./types";
