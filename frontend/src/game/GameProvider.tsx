import { useEffect, useReducer, type ReactNode } from "react";
import { socket } from "../socket/socket";
import { parsePayload } from "../socket/EventParsing";
import { gameReducer, initialGameState } from "./GameState";
import { GameContext } from "./GameContext";
import { z } from "zod";
import { useAuth } from "../auth/AuthContext";

const exceptionSchema = z.object({ message: z.string() });
//After a reconnect the server send a game:snapshot at once if our match still runs
const SNAPSHOT_WAIT_MS = 3000;

function turnDeadline(remainingMs: number | null): number | null
{
    return remainingMs === null ? null : performance.now() + remainingMs;
}

export function GameProvider({ children }: { children: ReactNode })
{
    const [state, dispatch] = useReducer(gameReducer, initialGameState);
    const { user } = useAuth();
    const userId = user?.id ?? null;

    useEffect(() =>
    {
        return () =>
        {
            dispatch({ type: "room_left" });
        };
    }, [userId]);

    useEffect(() =>
    {
        let snapshotTimer: ReturnType<typeof setTimeout> | undefined;

        function onRoomCreated(raw: unknown)
        {
            const payload = parsePayload("lobby:room_created", raw);
            if (payload === null)
                return;
            dispatch({ type: "room_created", roomId: payload.roomId });
        }
        function onRoomUpdated(raw: unknown)
        {
            const payload = parsePayload("lobby:room_updated", raw);
            if (payload === null)
                return;
            dispatch({ type: "room_updated", roomId: payload.roomId, players: payload.players });
        }
        function onRoomLeft(raw: unknown)
        {
            const payload = parsePayload("lobby:room_left", raw);
            if (payload === null)
                return;
            dispatch({ type: "room_left" });
        }
        function onLobbyError(raw: unknown)
        {
            const payload = parsePayload("lobby:error", raw);
            if (payload === null)
                return;
            dispatch({ type: "error", message: payload.message });
        }
        function onGameUpdates(raw: unknown)
        {
            const payload = parsePayload("game:updates", raw);
            if (payload === null)
                return;
            dispatch({
                type: "game_updates",
                matchId: payload.matchId,
                updates: payload.updates,
                turn: payload.turn,
                turnEndsAt: turnDeadline(payload.turnRemainingMs),
                timedOut: payload.timedOut,
            });
        }
        function onSnapshot(raw: unknown)
        {
            const payload = parsePayload("game:snapshot", raw);
            if (payload === null)
                return;
            clearTimeout(snapshotTimer);
            dispatch({
                type: "snapshot",
                matchId: payload.matchId,
                roomId: payload.roomId,
                snapshot: payload.snapshot,
                turn: payload.turn,
                turnEndsAt: turnDeadline(payload.turnRemainingMs),
            });
        }
        function onGameError(raw: unknown)
        {
            const payload = parsePayload("game:error", raw);
            if (payload === null)
                return;
            dispatch({ type: "error", message: payload.message });
        }
        function onPlayerDisconnected(raw: unknown)
        {
            const payload = parsePayload("game:player_disconnected", raw);
            if (payload === null)
                return;
            // The server sends the time left, not a date: count down from when it arrived, on a
            // clock no system time change can move. Fixed here, so a banner that remounts keeps it.
            const endsAt = performance.now() + payload.remainingMs;
            dispatch({ type: "player_disconnected", matchId: payload.matchId, userId: payload.userId, endsAt });
        }
        function onPlayerReconnected(raw: unknown)
        {
            const payload = parsePayload("game:player_reconnected", raw);
            if (payload === null)
                return;
            dispatch({
                type: "player_reconnected",
                matchId: payload.matchId,
                userId: payload.userId,
                turnEndsAt: turnDeadline(payload.turnRemainingMs),
            });
        }
        function onException(raw: unknown)
        {
            const result = exceptionSchema.safeParse(raw);
            dispatch({ type: "error", message: result.success ? result.data.message : "Request failed" });
        }
        function onConnect()
        {
            clearTimeout(snapshotTimer);
            dispatch({ type: "connected" });
            snapshotTimer = setTimeout(() => dispatch({ type: "snapshot_timeout" }), SNAPSHOT_WAIT_MS);
        }
        function onDisconnect()
        {
            clearTimeout(snapshotTimer);
            dispatch({ type: "connection_lost" });
        }

        socket.on("lobby:room_created", onRoomCreated);
        socket.on("lobby:room_updated", onRoomUpdated);
        socket.on("lobby:room_left", onRoomLeft);
        socket.on("lobby:error", onLobbyError);
        socket.on("game:updates", onGameUpdates);
        socket.on("game:snapshot", onSnapshot);
        socket.on("game:error", onGameError);
        socket.on("game:player_disconnected", onPlayerDisconnected);
        socket.on("game:player_reconnected", onPlayerReconnected);
        socket.on("exception", onException);
        socket.on("connect", onConnect);
        socket.on("disconnect", onDisconnect);
        return () =>
        {
            socket.off("lobby:room_created", onRoomCreated);
            socket.off("lobby:room_updated", onRoomUpdated);
            socket.off("lobby:room_left", onRoomLeft);
            socket.off("lobby:error", onLobbyError);
            socket.off("game:updates", onGameUpdates);
            socket.off("game:snapshot", onSnapshot);
            socket.off("game:error", onGameError);
            socket.off("game:player_disconnected", onPlayerDisconnected);
            socket.off("game:player_reconnected", onPlayerReconnected);
            socket.off("exception", onException);
            clearTimeout(snapshotTimer);
            socket.off("connect", onConnect);
            socket.off("disconnect", onDisconnect);
        };
    }, []);

    return (
        <GameContext value={{ state, dispatch }}>
            {children}
        </GameContext>
    );
}
