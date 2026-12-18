import type { ShotTarget } from "@pointblank/shared";
import { Navigate, useNavigate } from "react-router-dom";
import { GameRoom } from "./GameRoom";
import { useGame } from "../game/GameContext";
import { useAuth } from "../auth/AuthContext";
import { socket } from "../socket/socket";
import { useUsernames } from "../game/useUsernames";
import { useSocketStatus } from "../socket/SocketContext";
import { DisconnectBanner } from "../components/DisconnectBanner";
import { usePageTitle } from "../hooks/usePageTitle";

export function GameScreen()
{
	const { state, dispatch } = useGame();
	const { user } = useAuth();
	const navigate = useNavigate();
	const usernames = useUsernames(state.match?.players);
	const socketStatus = useSocketStatus();
	const opponentAway = socketStatus === "connected" ? state.opponentAway : null;
	usePageTitle("Match");

	function shoot(target: ShotTarget)
	{
		if (state.matchId === null || state.turn === null || !socket.connected)
			return;
		socket.emit("game:shoot", { matchId: state.matchId, target, turn: state.turn });
		dispatch({ type: "shot_sent" });
	}
	function backToLobby()
	{
		dispatch({ type: "room_left" });
		navigate("/lobby");
	}
	function forfeit()
	{
		if (state.roomId === null || !socket.connected)
			return;
		dispatch({ type: "lobby_request" });
		socket.emit("lobby:leave_room", { roomId: state.roomId });
	}

	// Right after a (re)connect a snapshot may still be coming: don't send a running match to /lobby
	if (state.match === null && state.matchEnded === null && socketStatus === "connected" && !state.awaitingSnapshot)
		return (<Navigate to="/lobby" replace />);
	if (state.match === null || user === null)
	{
		return (
			<div className="flex h-full items-center justify-center p-6">
				<div className="text-center text-sm text-muted">
					<p>Waiting for a match...</p>
					{state.error && <p className="mt-2 text-live-soft">{state.error}</p>}
				</div>
			</div>
		);
	}
	return (
		<div className="h-full overflow-y-auto bg-canvas text-ink">
		{socketStatus !== "connected" && (
			<p className="fixed inset-x-0 top-16 text-center text-sm text-live-soft">
				{socketStatus === "connecting" ? "Connecting..." : "Connection lost, reconnecting..."}
			</p>
		)}
		{opponentAway !== null && (
			<DisconnectBanner
				name={usernames[opponentAway.userId] ?? "Your opponent"}
				endsAt={opponentAway.endsAt}
			/>
		)}
		<GameRoom
			matchId={state.matchId}
			state={state.match}
			lastShot={state.lastShot}
			roundWinnerId={state.roundWinnerId}
			matchEnded={state.matchEnded}
			playerId={user.id}
			usernames={usernames}
			error={state.error ?? undefined}
			pending={state.pending || socketStatus !== "connected" || state.opponentAway !== null || state.awaitingSnapshot}
			opponentAway={opponentAway !== null}
			turnEndsAt={state.turnEndsAt}
			timedOut={state.timedOut}
			clockPaused={socketStatus !== "connected" || opponentAway !== null || state.awaitingSnapshot}
			updateLog={state.updateLog}
			syncRevision={state.syncRevision}
			shoot={shoot}
			onForfeit={forfeit}
			backToLobby={backToLobby}
		/>
		</div>
	);
}
