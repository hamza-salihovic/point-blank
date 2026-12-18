import { useSocketStatus } from "../socket/SocketContext";

export function ConnectionStatus()
{
    const status = useSocketStatus();

    if (status === "connected" || status === "offline")
        return (null);
    const label = status === "connecting" ? "Connecting…" : "Connection lost, reconnecting";
    const color = status === "connecting" ? "text-warn" : "text-live-soft";

    return (
        <span role="status" aria-live="polite" title={label} className={`text-xs ${color}`}>
            {label}
        </span>
    );
}
