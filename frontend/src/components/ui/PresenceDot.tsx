import type { PresenceStatus } from "@pointblank/shared";
import { Icon } from "./Icon";

const indicators = {
    ONLINE: { name: "online", label: "Online", color: "text-ok" },
    IN_GAME: { name: "in-game", label: "In a game", color: "text-amber-500" },
    OFFLINE: { name: "offline", label: "Offline", color: "text-live" },
} as const;

export function PresenceDot({ status, showLabel = false }: { status: PresenceStatus; showLabel?: boolean })
{
    const { name, label, color } = indicators[status];
    return (
        <span className="inline-flex shrink-0 items-center gap-1" title={showLabel ? undefined : label}>
            <Icon name={name} className={`size-4 ${color}`} />
            <span className={showLabel ? undefined : "sr-only"}>{label}</span>
        </span>
    );
}
