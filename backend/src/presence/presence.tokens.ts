export const PRESENCE_OFFLINE_GRACE_MS = Symbol("PRESENCE_OFFLINE_GRACE_MS");

// Keeps a reloading user ONLINE briefly so friends do not see ONLINE -> OFFLINE -> ONLINE.
export const DEFAULT_PRESENCE_OFFLINE_GRACE_MS = 5_000;
