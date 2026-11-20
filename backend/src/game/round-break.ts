// How long the room sees the round's result before the next round starts (#56).
// Injected, so tests can shorten it.
export const ROUND_BREAK_MS = Symbol("ROUND_BREAK_MS");
export const DEFAULT_ROUND_BREAK_MS = 3000;
