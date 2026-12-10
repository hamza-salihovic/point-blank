import { useEffect, useState } from "react";
import { fetchUser } from "../hooks/fetchUser";

export function useUsernames(ids: readonly string[] | undefined): Record<string, string>
{
    const [usernames, setUsernames] = useState<Record<string, string>>({});
    const key = ids?.join(",") ?? "";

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
                setUsernames(names);
            });
        return () =>
        {
            cancelled = true;
        };
    }, [key]);
    return (usernames);
}
