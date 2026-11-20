// How long a seat waits for its player when the connection drops mid-match (#25).
// Injected, so tests can shorten it.
export const RECONNECT_GRACE_MS = Symbol("RECONNECT_GRACE_MS");
export const DEFAULT_RECONNECT_GRACE_MS = 30_000;
