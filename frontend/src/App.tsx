import { FinishRegistration } from "./pages/FinishRegistration";
import { lazy, Suspense } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Register } from "./pages/Register";
import { Lobby } from "./pages/Lobby";
import { Privacy } from "./pages/Privacy";
import { NotFound } from "./pages/NotFound";
import { GameScreen } from "./pages/GameScreen";
import { Terms } from "./pages/Terms";
import { Leaderboard } from "./pages/Leaderboard";
import { Achievements } from "./pages/Achievements";
import { Profile } from "./pages/Profile";
import { ProtectedRoute } from "./components/ProtectedRoute";
import {AppShell} from "./components/AppShell";
import { PublicLayout } from "./components/PublicLayout";
import { useEffect, useRef } from "react";
import { useGame } from "./game/GameContext";

const GameLander = lazy(() =>
	import("./pages/GameLander").then((m) => ({ default: m.GameLander })),
);

export function App()
{
	const { state } = useGame();
	const navigate = useNavigate();
	const { pathname } = useLocation();
	const shownResultId = useRef<string | null>(null);
	const standaloneResultId = state.match === null ? state.matchEnded?.matchId ?? null : null;

	// A stand-in tab can be on any page when its match ends, but only AppShell's pages show the result (#118)
	useEffect(() =>
	{
		if (standaloneResultId === null || standaloneResultId === shownResultId.current)
			return;
		shownResultId.current = standaloneResultId;
		if (pathname !== "/lobby" && !pathname.startsWith("/play/"))
			navigate("/lobby");
	}, [standaloneResultId, pathname, navigate]);

	return (
	<Routes>
		<Route element={<PublicLayout />}>
			<Route path="/" element={<Landing />} />
			<Route path="/login" element={<Login />} />
			<Route path="/register" element={<Register />} />
			<Route path="/register/42" element={<FinishRegistration />} />
			<Route path="/privacy" element={<Privacy />} />
			<Route path="/terms" element={<Terms />} />
			<Route path="*" element={<NotFound />} />
		</Route>
		<Route path="/gameLander" element={ <Suspense fallback={null}> <GameLander /> </Suspense>}/>
		<Route element={<AppShell />}>
			<Route element={<ProtectedRoute />}>
				<Route path="/lobby" element={<Lobby />} />
				<Route path="/profile/:handle" element={<Profile />} />
				<Route path="/play/:roomId" element={<GameScreen />} />
				<Route path="/leaderboard" element={<Leaderboard />} />
				<Route path="/achievements" element={<Achievements />} />
			</Route>
		</Route>
	</Routes>
	);
}
