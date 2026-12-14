import { Link } from "react-router-dom";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { usePageTitle } from "../hooks/usePageTitle";

export function NotFound()
{
	usePageTitle("Not found");

	return (
		<div className="relative flex flex-1 flex-col">
			<div className="absolute right-5 top-5">
				<ThemeToggle />
			</div>
			<main className="flex flex-1 flex-col items-center justify-center gap-4 px-5 text-center">
				<p className="text-sm text-muted">404 · This page does not exist.</p>
				<Link to="/" className="text-sm text-ink underline underline-offset-4">
					go back
				</Link>
			</main>
		</div>
	);
}
