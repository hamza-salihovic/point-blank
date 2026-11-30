import { GameHud } from "../components/GameHud";
import { MatchResult } from "../components/MatchResult";
import type {
    MatchResult as MatchResultData,
    PlayerId,
    RunningMatchSnapshot,
    ShotOutcome,
    ShotTarget,
} from "@pointblank/shared";


type GameRoomProps =
{
    // Client-maintained match view state (reduced from `game:updates` in #43; the server
    // only sends `game:snapshot` on reconnect or stand-in takeover, not on normal turns).
    state: RunningMatchSnapshot;
    lastShot?: ShotOutcome | null;
    roundWinnerId?: PlayerId | null;
    matchEnded: { matchId: string; result: MatchResultData } | null;
    playerId: string;
    usernames: Record<string, string>;
    error?: string;
    pending?: boolean;
    shoot: (target: ShotTarget) => void;
    backToLobby: () => void;
};

export function GameRoom({state, lastShot, roundWinnerId, matchEnded, playerId, usernames, error, pending, shoot, backToLobby} : GameRoomProps)
{
    if (matchEnded)
    {
        return (
        <MatchResult
                matchId={matchEnded.matchId}
                result={matchEnded.result}
                playerId={playerId}
                usernames={usernames}
                backToLobby={backToLobby}
              />);
    }
    return (
    <GameHud
            state={state}
            lastShot={lastShot}
            roundWinnerId={roundWinnerId}
            playerId={playerId}
            usernames={usernames}
            shoot={shoot}
            error={error}
            pending={pending}
          />);
}
