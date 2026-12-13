import { Route, Routes } from "react-router-dom";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { Register } from "./pages/Register";
import { Lobby } from "./pages/Lobby";
import { Privacy } from "./pages/Privacy";
import { NotFound } from "./pages/NotFound";
import { GameScreen } from "./pages/GameScreen";
import { GameLander } from "./pages/GameLander";
import { Terms } from "./pages/Terms";
import { ProtectedRoute } from "./components/ProtectedRoute";
import {AppShell} from "./components/AppShell";
import { PublicLayout } from "./components/PublicLayout";

export function App()
{
	return (
	<Routes>
		<Route element={<PublicLayout />}>
			<Route path="/" element={<Landing />} />
			<Route path="/login" element={<Login />} />
			<Route path="/register" element={<Register />} />
			<Route path="/privacy" element={<Privacy />} />
			<Route path="/terms" element={<Terms />} />
			<Route path="*" element={<NotFound />} />
		</Route>
		<Route path="/gameLander" element={<GameLander />} />
		<Route element={<AppShell />}>
			<Route element={<ProtectedRoute />}>
				<Route path="/lobby" element={<Lobby />} />
				<Route path="/play/:roomId" element={<GameScreen />} />
			</Route>
		</Route>
	</Routes>
	);
}
