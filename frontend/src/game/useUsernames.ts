import { getBotDisplayName, isBotPlayer } from "@pointblank/shared";
import { usePublicUsers } from "../hooks/usePublicUsers";

export function useUsernames(ids: readonly string[] | undefined): Record<string, string>
{
    const users = usePublicUsers(ids?.filter((id) => !isBotPlayer(id)) ?? []);
    const names: Record<string, string> = {};
    for (const id of ids ?? [])
    {
        const name = isBotPlayer(id) ? getBotDisplayName(id) : users[id]?.username;
        if (name !== undefined)
            names[id] = name;
    }
    return (names);
}
