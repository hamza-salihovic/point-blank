import { Link } from "react-router-dom";

const linkClass = "transition-colors hover:text-ink";

export function Footer()
{
	return (
		<footer className="border-t border-line">
			<div className="mx-auto flex w-full justify-end gap-5 px-5 py-2 text-xs text-faint">
				<Link to="/privacy" className={linkClass}>Privacy Policy</Link>
				<Link to="/terms" className={linkClass}>Terms of Service</Link>
			</div>
		</footer>
	);
}
