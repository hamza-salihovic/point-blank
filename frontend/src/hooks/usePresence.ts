import type { PresenceSnapshot, PublicUser, UserPresence } from "@pointblank/shared";
import { useCallback, useEffect, useState } from "react";
import { parsePayload } from "../socket/EventParsing";
import { blockChanges } from "./friends";
import { socket } from "../socket/socket";

// The page's REST results are the baseline. A slow response must not overwrite
// a more recent socket update, including a block that hides lastOnline.
export function usePresence()
{
    const [presence, setPresence] = useState<Record<string, PresenceSnapshot>>({});
    const [revision, setRevision] = useState(0);

    const seed = useCallback((users: PublicUser[]) =>
    {
        setPresence((previous) =>
        {
            const next = { ...previous };
            for (const user of users)
                next[user.id] ??= user.presence;
            return next;
        });
    }, []);

    useEffect(() =>
    {
        function onUpdate(raw: UserPresence)
        {
            const update = parsePayload("presence:update", raw);
            if (update)
                setPresence((previous) => ({ ...previous, [update.userId]: update }));
        }

        function refresh()
        {
            setPresence({});
            setRevision((value) => value + 1);
        }

        socket.on("presence:update", onUpdate);
        socket.on("connect", refresh);
        blockChanges.addEventListener("change", refresh);
        return () =>
        {
            socket.off("presence:update", onUpdate);
            socket.off("connect", refresh);
            blockChanges.removeEventListener("change", refresh);
        };
    }, []);

    return { presence, revision, seed };
}
