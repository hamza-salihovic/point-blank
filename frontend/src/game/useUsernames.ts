import { getBotDisplayName, isBotPlayer } from "@pointblank/shared";
import { useEffect, useState } from "react";
import { fetchUser } from "../hooks/fetchUser";

export function useUsernames(ids: readonly string[] | undefined): Record<string, string>
{
    const [humanNames, setHumanNames] = useState<Record<string, string>>({});
    const key = ids?.filter((id) => !isBotPlayer(id)).join(",") ?? "";

    useEffect(() =>
    {
        if (key === "")
            return;
        let cancelled = false;
        Promise.allSettled(key.split(",").map((id) => fetchUser(id)))
            .then((results) =>
            {
                if (cancelled)
                    return;
                const names: Record<string, string> = {};
                for (const result of results)
                {
                    if (result.status === "fulfilled")
                        names[result.value.id] = result.value.username;
                }
                setHumanNames(names);
            });
        return () =>
        {
            cancelled = true;
        };
    }, [key]);

    const names: Record<string, string> = {};
    for (const id of ids ?? [])
    {
        const name = isBotPlayer(id) ? getBotDisplayName(id) : humanNames[id];
        if (name !== undefined)
            names[id] = name;
    }
    return (names);
}
