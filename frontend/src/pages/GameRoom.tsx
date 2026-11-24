import { GameHud } from "../components/GameHud";
import { MatchResult } from "../components/MatchResult";
import type { GameState, GameMatchEndedPayload, ShotTarget } from "@pointblank/shared";


type GameRoomProps =
{
    state: GameState;
    matchEnded: GameMatchEndedPayload | null;
    playerId: string;
    usernames: Record<string, string>;
    error?: string;
    pending?: boolean;
    shoot: (target: ShotTarget) => void;
    backToLobby: () => void;
};

export function GameRoom({state, matchEnded, playerId, usernames, error, pending, shoot, backToLobby} : GameRoomProps)
{
    if (matchEnded)
    {
        return (
        <MatchResult
                result={matchEnded}
                playerId={playerId}
                usernames={usernames}
                backToLobby={backToLobby}
              />);
    }
    return (
    <GameHud
            state={state}
            playerId={playerId}
            usernames={usernames}
            shoot={shoot}
            error={error}
            pending={pending}
          />);
}
