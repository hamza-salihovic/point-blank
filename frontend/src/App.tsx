import { GameRoom } from "./pages/GameRoom";
import { fakeMatchResult, fakeGameState, fakeUsernames, PLAYER_ID } from "./components/fakeGameState";
import type { ShotTarget } from "@pointblank/shared";
import { GameLander } from "./pages/gameLander";

export function App()
{
  function shoot(target: ShotTarget)
  {
    // eslint-disable-next-line no-console -- temporary: shoot is wired to game:shoot in #43
    console.log("shoot:", target);
  }
  function backToLobby()
  {
    // eslint-disable-next-line no-console -- temporary: navigates to the lobby in #42
    console.log("Back to the lobby");
  }
  if (import.meta.env.DEV && window.location.pathname === "/gameLander") {
  return <GameLander />;
  }
  return (
    <main className={"min-h-screen bg-zinc-950 text-zinc-100"}>
      <GameRoom
        state={fakeGameState}
        matchEnded={fakeMatchResult}
        playerId={PLAYER_ID}
        usernames={fakeUsernames}
        shoot={shoot}
        backToLobby={backToLobby}
      />
      {import.meta.env.DEV && (
        <div className={"fixed top-5 m-4 z-10 min-h-0.5 bg-gray-900 rounded-2xl p-1"}><a href="/gameLander">3d gameLander</a></div>
      )}
    </main>
  );
}