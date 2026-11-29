import { Link } from "react-router-dom";

export function NotFound()
{
	return (
		<main>
		<p> 404 This page does not exist.</p>
		<Link to="/">go back</Link>
		</main>
	);
}
