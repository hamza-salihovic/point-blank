import { Link } from "react-router-dom";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { usePageTitle } from "../hooks/usePageTitle";

// `embedded` renders the page inside the app shell, which already supplies the header and theme toggle
export function NotFound({ embedded = false }: { embedded?: boolean })
{
	usePageTitle("Not found");

	const body = (
		<main
			className={`flex flex-col items-center justify-center gap-4 px-5 text-center ${
				embedded ? "min-h-[50vh]" : "flex-1"
			}`}
		>
			<p className="text-sm text-muted">404 · This page does not exist.</p>
			<Link to="/" className="text-sm text-ink underline underline-offset-4">
				go back
			</Link>
		</main>
	);

	if (embedded)
		return body;

	return (
		<div className="relative flex flex-1 flex-col">
			<div className="absolute right-5 top-5">
				<ThemeToggle />
			</div>
			{body}
		</div>
	);
}
