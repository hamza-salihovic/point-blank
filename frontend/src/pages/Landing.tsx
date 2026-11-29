import { Link } from "react-router-dom";

const linkClass = "bg-gray-300 rounded-2xl px-2 py-0.5";

export function Landing()
{
	const roomid = "1234qwer" //dummy value until someone that knows anything will be able to hook it up to something.
	return (
		<div className="flex min-h-dvh flex-col">
			<header className="flex items-center gap-5 p-2.5">
				<h1 className="grow">pointblank</h1>
				<ul className="m-0 flex gap-5 p-0">
					<li><Link to="/login" className={linkClass}>Login</Link></li>
					<li><Link to="/register" className={linkClass}>Register</Link></li>
					<li><Link to="/lobby" className={linkClass}>Lobby</Link></li>
					<li><Link to={`/play/${roomid}`} className={linkClass}>play lobby</Link></li>
					<li><Link to="/gameRoom" className={linkClass}>demo gameRoom</Link></li>
					<li><Link to="/gameLander" className={linkClass}>demo gameLander</Link></li>
				</ul>
			</header>

			<main className="grow p-2.5">
				<p>body.</p>
			</main>

			<footer className="p-2.5">
				<ul className="m-0 flex justify-end gap-5 p-0">
					<li><Link to="/privacy" className={`${linkClass.replace("bg-gray-300", "")} bg-cyan-300`}>Privacy</Link></li>
					<li><Link to="/terms" className={linkClass}>Terms</Link></li>
				</ul>
			</footer>
		</div>
	);
}
