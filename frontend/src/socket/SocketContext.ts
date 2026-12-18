import { createContext, useContext } from "react";

export type SocketStatus = "offline" | "connecting" | "connected" | "reconnecting";
export const SocketContext = createContext<SocketStatus>("offline");

export function useSocketStatus()
{
    return useContext(SocketContext);
}
