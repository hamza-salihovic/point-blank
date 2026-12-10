import { useSocketStatus } from "../socket/SocketContext";

export function ConnectionStatus()
{
    const status = useSocketStatus();

    if (status === "connected" || status === "offline")
        return (null);
    const label = status === "connecting" ? "Connecting..." : "Connection lost, reconnecting";
    const color = status === "connecting" ? "text-amber-400" : "text-red-500";

    return (
        <span role="status" title={label} className={color}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                strokeLinecap="round" strokeLinejoin="round" className="size-5 motion-safe:animate-spin">
                    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                    <path d="M21 3v5h-5" />
            </svg>
            <span className="sr-only">{label}</span>
        </span>
    );
}
