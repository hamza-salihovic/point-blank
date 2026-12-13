import { Link, NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useGame } from "../game/GameContext";
import { useEffect, useRef } from "react";
import { ConnectionStatus } from "./ConnectionStatus";
import { MatchResult } from "./MatchResult";
import { Footer } from "./Footer";

const navLinkClass = "rounded-2xl px-2 py-0.5 bg-zinc-300";


export function AppShell()
{
	const { user, logout } = useAuth();
	const { state, dispatch } = useGame();
	const n = useNavigate();
	const location = useLocation();
	const matchId = state.matchId;
	const roomId = state.roomId;
	const matchOver = state.matchEnded !== null;
	const shownMatchId = useRef<string | null>(null);
	// A stand-in tab can get a match's end without ever having seen the match (#118)
	const standaloneResult = state.match === null ? state.matchEnded : null;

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
	function backToLobby()
	{
		dispatch({ type: "room_left" });
		n("/lobby");
	}
	function clearStandaloneResult()
	{
		if (standaloneResult !== null)
			dispatch({ type: "room_left" });
	}
	
return (
		<div className="flex h-screen flex-col overflow-hidden">
	<header className="flex items-center gap-5 p-2.5">
		<Link to="/" className="text-lg font-semibold tracking-tight">pointblank</Link>
		<nav>
		<ul className="m-0 flex gap-5 p-0">
			<li><NavLink to="/lobby" className={navLinkClass} onClick={clearStandaloneResult}>Lobby</NavLink></li>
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
		{standaloneResult !== null && user !== null ? (
			<div className="h-full overflow-y-auto text-zinc-100">
				<MatchResult
					matchId={standaloneResult.matchId}
					result={standaloneResult.result}
					playerId={user.id}
					usernames={{}}
					backToLobby={backToLobby}
				/>
			</div>
		) : (
			<Outlet />
		)}
	</main>

	<Footer />
	</div>
);
}
