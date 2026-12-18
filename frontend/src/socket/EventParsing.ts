import type { z } from "zod";
import { serverEvents } from "@pointblank/shared";

type ServerEventName = keyof typeof serverEvents;
type ServerPayload<E extends ServerEventName> = z.infer<(typeof serverEvents)[E]>;

export function parsePayload<E extends ServerEventName>(event: E, raw: unknown): ServerPayload<E> | null
{
    const result = serverEvents[event].safeParse(raw);
    if (!result.success)
    {
        // eslint-disable-next-line no-console -- #43: invalid payloads are logged and dropped
        console.warn(`Dropped invalid "${event}" payload`, result.error);
        return (null);
    }
    return result.data as ServerPayload<E>;
}
