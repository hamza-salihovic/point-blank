import type { PublicUser } from "@pointblank/shared";
import { useEffect, useState } from "react";
import { fetchUser } from "./fetchUser";

export function usePublicUsers(ids: readonly string[], revision = 0, onLoad?: (users: PublicUser[]) => void)
{
    const [users, setUsers] = useState<Record<string, PublicUser>>({});
    const key = ids.join(",");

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
                const profiles: Record<string, PublicUser> = {};
                for (const result of results)
                {
                    if (result.status === "fulfilled")
                        profiles[result.value.id] = result.value;
                }
                setUsers(profiles);
                onLoad?.(Object.values(profiles));
            });
        return () =>
        {
            cancelled = true;
        };
    }, [key, revision, onLoad]);

    return users;
}
