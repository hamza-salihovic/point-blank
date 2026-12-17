import { useState } from "react";
import {
	BOT_DIFFICULTIES,
	DEFAULT_BOT_DIFFICULTY,
	botDifficultySchema,
	getBotDisplayName,
	isBotPlayer,
	roomIdSchema,
	type BotDifficulty,
	type LobbyPlayBotInput,
} from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";
import { useChat } from "../chat/ChatContext";
import { Alert } from "../components/ui/Alert";
import { Button, ButtonLink } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { FormField } from "../components/ui/FormField";
import { useGame } from "../game/GameContext";
import { useUsernames } from "../game/useUsernames";
import { usePageTitle } from "../hooks/usePageTitle";
import { socket } from "../socket/socket";
import { useSocketStatus } from "../socket/SocketContext";
import { Link } from "react-router-dom";

export function Lobby()
{
	usePageTitle("Lobby");
	const { state, dispatch } = useGame();
	const [roomName, setRoomName] = useState("");
	const [difficulty, setDifficulty] = useState<BotDifficulty>(DEFAULT_BOT_DIFFICULTY);
	const socketStatus = useSocketStatus();
	const [formError, setFormError] = useState<string | null>(null);
	const { user } = useAuth();
	const usernames = useUsernames(state.roomPlayers);
	const disabled = socketStatus !== "connected" || state.pending;
	const { state: chat, retryInvite } = useChat();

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

	function playBot(): void
	{
		setFormError(null);
		dispatch({ type: "lobby_request" });
		socket.emit("lobby:play_bot", { difficulty } satisfies LobbyPlayBotInput);
	}

	const shownError = formError ?? state.error;

	if (state.roomId !== null)
	{
		const roomId = state.roomId;
		const matchRunning = state.match !== null && state.matchEnded === null;
		// Only this room's invite: an old one for a room that's gone stays hidden
		const invite = chat.invite?.roomId === roomId ? chat.invite : null;

		return (
			<main className="h-full overflow-y-auto px-5 py-12">
				<Card className="mx-auto w-full max-w-sm">
					<h1 className="text-xl font-semibold tracking-tight">
						Room <span className="font-mono">{roomId}</span>
					</h1>
					<ul className="mt-4 flex flex-col gap-1 text-sm text-ink">
						{state.roomPlayers.map((id) =>
						{
							const me = user !== null && id === user.id;
							const name = me ? user.username : usernames[id] ?? "Unknown";
							return (
								<li key={id} className="flex items-baseline gap-2">
									{/* A CPU has no profile to link to */}
									{isBotPlayer(id)
										? <span>{name}</span>
										: <Link to={`/profile/${id}`} className="hover:underline">{name}</Link>}
									{me && <span className="text-xs text-faint">(you)</span>}
								</li>
							);
						})}
					</ul>
					<div className="mt-6 flex flex-col gap-2">
						{matchRunning ? (
							<ButtonLink to={`/play/${encodeURIComponent(roomId)}`} full>Back to your match</ButtonLink>
						) : (
							<>
								{state.roomPlayers.length < 2 && <p className="text-sm text-muted">Waiting for opponent...</p>}
								{invite?.status === "sending" && <p className="text-sm text-muted">Sending your invite to {invite.partner.username}...</p>}
								{invite?.status === "failed" && (
									<>
										<Alert variant="error">{invite.partner.username} didn't get your invite: {invite.error}</Alert>
										<Button variant="secondary" full disabled={socketStatus !== "connected"} onClick={retryInvite}>Send the invite again</Button>
									</>
								)}
								<Button
									variant="secondary"
									full
									disabled={disabled}
									onClick={() => { dispatch({ type: "lobby_request" }); socket.emit("lobby:leave_room", { roomId }); }}
								>
									Leave
								</Button>
							</>
						)}
					</div>
				</Card>
			</main>
		);
	}
	return (
		<main className="h-full overflow-y-auto px-5 py-12">
			<Card className="mx-auto w-full max-w-sm">
				<h1 className="text-xl font-semibold tracking-tight">Play</h1>
				<p className="mt-2 text-sm text-muted">
					Share a room name to play with a friend, or play against the CPU.
				</p>
				<div className="mt-6 flex flex-col gap-3">
					<FormField
						id="room-name"
						label="Room name"
						value={roomName}
						placeholder="room name"
						onChange={(event) => { setRoomName(event.target.value); setFormError(null); }}
					/>
					<Button full disabled={disabled} onClick={() => send("lobby:create_room")}>Create</Button>
					<Button variant="secondary" full disabled={disabled} onClick={() => send("lobby:join_room")}>Join</Button>
					<div className="mt-2 border-t border-line pt-5">
						<label htmlFor="cpu-difficulty" className="mb-1.5 block text-sm text-muted">
							CPU difficulty
						</label>
						<select
							id="cpu-difficulty"
							className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-line-strong disabled:opacity-40"
							value={difficulty}
							disabled={disabled}
							onChange={(event) => setDifficulty(botDifficultySchema.parse(event.currentTarget.value))}
						>
							{BOT_DIFFICULTIES.map((preset) => (
								<option key={preset} value={preset}>{getBotDisplayName(preset)}</option>
							))}
						</select>
					</div>
					<Button variant="secondary" full disabled={disabled} onClick={playBot}>Play vs CPU</Button>
					{shownError !== null && <Alert variant="error">{shownError}</Alert>}
				</div>
			</Card>
		</main>
	);
}
