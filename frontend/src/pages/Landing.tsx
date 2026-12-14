import { Link } from "react-router-dom";
import { Logo } from "../components/ui/Logo";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { usePageTitle } from "../hooks/usePageTitle";

const navLinkClass = "text-sm text-muted transition-colors hover:text-ink";
const demoLinkClass = "text-sm text-faint transition-colors hover:text-ink";

export function Landing()
{
	usePageTitle("Home");

	return (
		<div className="flex flex-1 flex-col">
			<header className="border-b border-line">
				<div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-8 gap-y-3 px-5 py-4">
					<Logo />
					<nav aria-label="Main" className="ml-auto">
						<ul className="flex flex-wrap items-center gap-x-5 gap-y-2">
							<li><Link to="/login" className={navLinkClass}>Login</Link></li>
							<li><Link to="/register" className={navLinkClass}>Register</Link></li>
							<li><Link to="/lobby" className={navLinkClass}>Lobby</Link></li>
							<li><Link to="/gameLander" className={demoLinkClass}>Demo gameLander</Link></li>
							<li className="pl-1"><ThemeToggle /></li>
						</ul>
					</nav>
				</div>
			</header>

			<main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-5 py-16">
				<div className="max-w-md">
					<h1 className="text-2xl font-semibold tracking-tight">One shotgun. Two players.</h1>
					<p className="mt-3 text-sm leading-6 text-muted">
						Live and blank shells are dealt in a hidden order. The counts are public, the
						order is not — so every shot is a read on the odds.
					</p>
				</div>
			</main>
		</div>
	);
}
