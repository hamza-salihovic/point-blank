import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import {logoutUser} from "../hooks/logoutUser";
import {fetchMe} from "../hooks/fetchMe";
import {useEffect, useState} from "react";
import {AuthUser} from "@pointblank/shared";

const navLinkClass = "rounded-2xl px-2 py-0.5 bg-zinc-300";


export function AppShell()
{
	const n = useNavigate();
	async function handleLogout() { // getting logout logic
		await logoutUser();
		n("/");
	}
	
	const [me, setMe] = useState<AuthUser | null>(null);//getting current user.
	useEffect(() => { fetchMe().then(setMe).catch(()=> setMe(null))}, []);
	
return (
		<div className="flex h-screen flex-col overflow-hidden">
	<header className="flex items-center gap-5 p-2.5">
		<Link to="/" className="text-lg font-semibold tracking-tight">pointblank</Link>
		<nav>
		<ul className="m-0 flex gap-5 p-0">
			<li><NavLink to="/lobby" className={navLinkClass}>Lobby</NavLink></li>
			<li><NavLink to="/play/fromappshell"className={navLinkClass}>Play</NavLink></li>
			<li><NavLink to="/gameRoom" className={navLinkClass}>Demo room</NavLink></li>
		</ul>
		</nav>
		<div className="ml-auto flex items-center gap-5">
		<p>{me ? me.username : "getting your name"}</p>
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
