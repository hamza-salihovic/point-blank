import { Link, NavLink, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { useGame } from "../game/GameContext";
import { useUsernames } from "../game/useUsernames";
import { useEffect, useRef, useState } from "react";
import { ConnectionStatus } from "./ConnectionStatus";
import { Footer } from "./Footer";
import { MatchResult } from "./MatchResult";
import { SocialDrawer } from "./social/SocialDrawer";
import { Button, ButtonLink } from "./ui/Button";
import { Logo } from "./ui/Logo";
import { ThemeToggle } from "./ui/ThemeToggle";
import { useChat } from "../chat/ChatContext";

function navLinkClass({ isActive }: { isActive: boolean }): string
{
	const base = "text-sm transition-colors";
	return isActive ? `${base} text-ink` : `${base} text-muted hover:text-ink`;
}

export function AppShell()
{
	const { user, logout } = useAuth();
	const { state, dispatch } = useGame();
	const n = useNavigate();
	const location = useLocation();
	const [socialOpen, setSocialOpen] = useState(false);
	const matchId = state.matchId;
	const roomId = state.roomId;
	const matchOver = state.matchEnded !== null;
	const shownMatchId = useRef<string | null>(null);
	// A stand-in tab can get a match's end without ever having seen the match (#118)
	const standaloneResult = state.match === null ? state.matchEnded : null;
	const standaloneResultPlayers = standaloneResult !== null && standaloneResult.result.kind !== "terminated"
		? Object.keys(standaloneResult.result.roundWins)
		: undefined;
	const usernames = useUsernames(standaloneResultPlayers);
	const { state: chat } = useChat();
	const resultPath = useRef<string | null>(null);

	// Any link, including the ones in the friends drawer, leaves the standalone result behind
	useEffect(() =>
	{
		if (standaloneResult === null)
		{
			resultPath.current = null;
			return;
		}
		if (resultPath.current === null)
		{
			// On any other page, App is about to move to the lobby to show the result. That move must not count as leaving it
			if (location.pathname === "/lobby" || location.pathname.startsWith("/play/"))
				resultPath.current = location.pathname;
		}
		else if (location.pathname !== resultPath.current)
		{
			resultPath.current = null;
			dispatch({ type: "room_left" });
		}
	}, [standaloneResult, location.pathname, dispatch]);

	useEffect(() =>
	{
		const target = roomId !== null ? `/play/${encodeURIComponent(roomId)}` : null;
		if (matchId !== null && !matchOver && matchId !== shownMatchId.current && target !== null && location.pathname !== target)
			n(target);
		shownMatchId.current = matchId;
	}, [matchId, matchOver, roomId, location.pathname, n]);

	async function handleLogout() {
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
			<header className="border-b border-line">
				<div className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
					<Link to="/" className="text-ink">
						<Logo />
					</Link>

					<nav>
						<ul className="flex items-center gap-5">
							<li><NavLink to="/lobby" className={navLinkClass} onClick={clearStandaloneResult}>Lobby</NavLink></li>
							<li><NavLink to="/leaderboard" className={navLinkClass} onClick={clearStandaloneResult}>Leaderboard</NavLink></li>
							<li><NavLink to="/achievements" className={navLinkClass} onClick={clearStandaloneResult}>Achievements</NavLink></li>
						</ul>
					</nav>

					<div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
						{user && (
							<NavLink
								to={`/profile/${user.username}`}
								onClick={clearStandaloneResult}
								className="text-xs text-muted transition-colors hover:text-ink"
							>
								{user.username}
							</NavLink>
						)}
						<ConnectionStatus />
						<ThemeToggle />
						<Button variant="secondary" size="sm" aria-expanded={socialOpen} onClick={() => setSocialOpen(!socialOpen)} className="relative">
							Friends
							{chat.unread.length > 0 && (
								<span className="absolute -right-1 -top-1 size-2.5 rounded-full bg-live">
									<span className="sr-only">, new messages</span>
								</span>
							)}
						</Button>
						<Button variant="ghost" size="sm" onClick={handleLogout}>logout</Button>
						<ButtonLink to="/login" variant="secondary" size="sm">switch account</ButtonLink>
					</div>
				</div>
			</header>

			<div className="flex min-h-0 flex-1">
				<main className="min-h-0 min-w-0 flex-1 overflow-hidden">
					{standaloneResult !== null && user !== null ? (
						<div className="h-full overflow-y-auto">
							<MatchResult
								matchId={standaloneResult.matchId}
								result={standaloneResult.result}
								playerId={user.id}
								usernames={usernames}
								backToLobby={backToLobby}
							/>
						</div>
					) : (
						<Outlet />
					)}
				</main>
				{socialOpen && <SocialDrawer onClose={() => setSocialOpen(false)} />}
			</div>

			<Footer />
		</div>
	);
}
