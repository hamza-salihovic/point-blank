import { useState } from "react";
import { useGame } from "../game/GameContext";
import { roomIdSchema } from "@pointblank/shared";
import { socket } from "../socket/socket";
import { useSocketStatus } from "../socket/SocketContext";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useUsernames } from "../game/useUsernames";

const pageClass = "flex h-full overflow-y-auto bg-zinc-950 p-4 text-zinc-100";
const cardClass = "m-auto flex w-full max-w-sm flex-col gap-4 rounded-lg border border-zinc-700 p-6";
const buttonClass = "rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 disabled:opacity-40";

export function Lobby()
{
	const { state, dispatch } = useGame();
	const [roomName, setRoomName] = useState("");
	const socketStatus = useSocketStatus();
	const [formError, setFormError] = useState<string | null>(null);
	const { user } = useAuth();
	const usernames = useUsernames(state.roomPlayers);

	function send(event: "lobby:create_room" | "lobby:join_room")
	{
		const result = roomIdSchema.safeParse(roomName);
		if (!result.success)
		{
			setFormError(result.error.issues[0].message);
			return;
		}
		setFormError(null);
		dispatch({ type: "lobby_request" });
		socket.emit(event, { roomId: result.data });
	}
	const shownError = formError ?? state.error;

	if (state.roomId !== null)
	{
		const roomId = state.roomId;
		const matchRunning = state.match !== null && state.matchEnded === null;

		return (
			<main className={pageClass}>
				<div className={cardClass}>
				<h2 className="text-xl font-bold">Room {roomId}</h2>
				<ul>
					{state.roomPlayers.map((id) => (
						<li key={id}>
							{usernames[id] ?? "Unknown"}
							{id === user?.id && " *"}
						</li>
					))}
				</ul>
				{matchRunning ? (
					<Link to={`/play/${encodeURIComponent(roomId)}`} className={buttonClass}>Back to your match</Link>
				) : (
					<>
						{state.roomPlayers.length < 2 && <p className="text-zinc-400">Waiting for opponent...</p>}
						<button type="button" disabled={socketStatus !== "connected" || state.pending} onClick={() => { dispatch({ type: "lobby_request" }); socket.emit("lobby:leave_room", { roomId }); }} className={buttonClass}>Leave</button>
					</>
				)}
				</div>
			</main>
		);
	}
	return (
		<main className={pageClass}>
			<div className={cardClass}>
				<label htmlFor="room-name" className="font-bold">Room name</label>
				<input
					id="room-name"
					value={roomName}
					onChange={(e) => setRoomName(e.target.value)}
					className="rounded-lg border border-zinc-600 bg-zinc-900 px-3 py-2"
				/>
				<button type="button" disabled={socketStatus !== "connected" || state.pending} onClick={() => send("lobby:create_room")} className={buttonClass}>Create</button>
				<button type="button" disabled={socketStatus !== "connected" || state.pending} onClick={() => send("lobby:join_room")} className={buttonClass}>Join</button>
				{shownError !== null && <p className="text-red-500" role="alert">{shownError}</p>}
			</div>
		</main>
	);
}
