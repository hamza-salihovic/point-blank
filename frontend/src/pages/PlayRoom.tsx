import { useParams } from "react-router-dom";

// Dummy check for now: a roomId is "valid" if it is non-empty.
// The real room lookup arrives with the game backend wiring.
const isValidRoomId = (roomId: string | undefined): roomId is string =>
roomId !== undefined && roomId.trim() !== "";

export function PlayRoom()
{
	const { roomId } = useParams();
	if (!isValidRoomId(roomId))
	{
		return (
		<main>
			<p>Invalid room id.</p>
		</main>
		);
	}
	return (
		<main>
		<p>This is the game room page for room {roomId}.</p>
		</main>
	);
}
