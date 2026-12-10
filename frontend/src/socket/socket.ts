import { io, type Socket } from "socket.io-client";
import type { z } from "zod";
import { clientEvents, serverEvents } from "@pointblank/shared";

type ClientToServerEvents =
{
    [K in keyof typeof clientEvents]: (payload: z.infer<(typeof clientEvents)[K]>) => void;
};

type ServerToClientEvents =
{
    [K in keyof typeof serverEvents]: (payload: z.infer<(typeof serverEvents)[K]>) => void;
};

// Not part of the shared contract: NestJS sends it when a message fails validation
type ExceptionEvent =
{
    exception: (payload: unknown) => void;
};

export const socket: Socket<ServerToClientEvents & ExceptionEvent, ClientToServerEvents> = io({ autoConnect: false });
