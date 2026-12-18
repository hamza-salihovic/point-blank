import { useEffect, useState, type ReactNode } from "react";
import { useAuth } from "../auth/AuthContext";
import { socket } from "./socket";
import { SocketContext, type SocketStatus } from "./SocketContext";

export function SocketProvider({ children }: { children:ReactNode })
{
    const   {user, logout} = useAuth();
    const   userId = user?.id ?? null;
    const   [status, setStatus] = useState<SocketStatus>("connecting");

    useEffect(() =>
    {
        if (userId === null)
            return;

        function onConnect()
        {
            setStatus("connected");
        }
        function onDisconnect()
        {
            setStatus(socket.active ? "reconnecting" : "connecting");
        }
        function onConnectError(error: Error)
        {
            if (error.message === "Unauthorized")
                logout().catch(() => {});
            else
                setStatus("reconnecting");
        }
        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);
        socket.on("connect_error", onConnectError);
        socket.connect();

        return () =>
        {
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
            socket.off("connect_error", onConnectError);
            socket.disconnect();
            setStatus("connecting");
        };
    }, [userId, logout]);

    const   shown = userId !== null ? status : "offline";
    return (
        <SocketContext value={shown}>
            {children}
        </SocketContext>
    );
}
