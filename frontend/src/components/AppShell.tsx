import { Link, NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useGame } from "../game/GameContext";
import { useEffect, useRef } from "react";
import { ConnectionStatus } from "./ConnectionStatus";

const navLinkClass = "rounded-2xl px-2 py-0.5 bg-zinc-300";


export function AppShell()
{
	const { user, logout } = useAuth();
	const { state } = useGame();
	const n = useNavigate();
	const location = useLocation();
	const matchId = state.matchId;
	const roomId = state.roomId;
	const matchOver = state.matchEnded !== null;
	const shownMatchId = useRef<string | null>(null);

	useEffect(() =>
	{
		const target = roomId !== null ? `/play/${encodeURIComponent(roomId)}` : null;
		if (matchId !== null && !matchOver && matchId !== shownMatchId.current && target !== null && location.pathname !== target)
			n(target);
		shownMatchId.current = matchId;
	}, [matchId, matchOver, roomId, location.pathname, n]);

	async function handleLogout() { // getting logout logic
		await logout();
		n("/");
	}
	
return (
		<div className="flex h-screen flex-col overflow-hidden">
	<header className="flex items-center gap-5 p-2.5">
		<Link to="/" className="text-lg font-semibold tracking-tight">pointblank</Link>
		<nav>
		<ul className="m-0 flex gap-5 p-0">
			<li><NavLink to="/lobby" className={navLinkClass}>Lobby</NavLink></li>
		</ul>
		</nav>
		<div className="ml-auto flex items-center gap-5">
		<p>{user ? user.username : "getting your name"}</p>
		<ConnectionStatus />
		<button className="rounded-2xl px-2 py-0.5 bg-zinc-300" onClick={handleLogout}>logout</button>
		<Link to="/login" className="rounded-2xl px-2 py-0.5 bg-zinc-300">switch account</Link>
		</div>
	</header>

	<main className="flex-1 overflow-hidden m-1 border-2">
		<Outlet />
	</main>

	<footer className="flex justify-end gap-5 p-2.5 z-10">
		<Link to="/privacy" className="rounded-2xl px-2 py-0.5 bg-cyan-300">Privacy</Link>
		<Link to="/terms" className="rounded-2xl px-2 py-0.5 bg-cyan-300">Terms</Link>
	</footer>
	</div>
);
}
