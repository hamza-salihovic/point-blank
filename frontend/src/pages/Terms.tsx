import { Link } from "react-router-dom";
import { TEAM_CONTACT } from "../legal";

export function Terms()
{
	return (
		<main className="grow bg-zinc-950 p-4 text-zinc-100">
			<article className="mx-auto max-w-prose space-y-4">
				<h1 className="text-3xl font-bold">Terms of Service</h1>
				<p>Point Blank is a student project made at 42 Vienna. By creating an account or playing, you agree to these terms.</p>
				<h2 className="pt-4 text-xl font-bold">Who can use Point Blank</h2>
				<ul className="list-disc space-y-1 pl-6">
					<li>Anyone with an account can play. Creating an account is free.</li>
					<li>The site is a school project: it is not published on the internet and only runs where the project is set up, for example during its evaluation.</li>
				</ul>
				<h2 className="pt-4 text-xl font-bold">Your account</h2>
				<ul className="list-disc space-y-1 pl-6">
					<li>One account per person. Don't create accounts to get around a ban or to play against yourself.</li>
					<li>Keep your password to yourself. You are responsible for what happens with your account.</li>
					<li>Usernames are 3 to 20 characters: lowercase letters, digits and <code className="text-cyan-400">_</code>. Don't pick a name that insults others or pretends to be someone else.</li>
					<li>Use an email address you are allowed to use.</li>
				</ul>
				<h2 className="pt-4 text-xl font-bold">Fair play</h2>
				<ul className="list-disc space-y-1 pl-6">
					<li>Play the game as it is meant to be played: no cheating, no scripts or bots playing for you, and no abusing bugs.</li>
					<li>If you find a bug, tell {TEAM_CONTACT} instead of using it.</li>
					<li>Treat other players with respect, in matches and in messages: no insults, harassment, threats or spam.</li>
					<li>Don't use the site to attack it or other players, or to get at data that isn't yours.</li>
				</ul>
				<h2 className="pt-4 text-xl font-bold">No warranty</h2>
					<p>Point Blank is a student project, provided as it is. It can have bugs, be offline or lose data at any time, and there is no guarantee that it works. Nobody is liable for problems caused by using it.</p>
				<h2 className="pt-4 text-xl font-bold">Breaking the rules</h2>
					<p>Accounts that break these terms can be suspended or removed, without warning.</p>
				<h2 className="pt-4 text-xl font-bold">Changes</h2>
					<p>These terms can change while the project is being developed. The current version is always on this page.</p>
				<h2 className="pt-4 text-xl font-bold">Questions</h2>
					<p>For questions about these terms, or to have your account removed, contact {TEAM_CONTACT}. How your data is handled is explained in the <Link to="/privacy" className="text-cyan-600 underline">Privacy Policy</Link>.</p>
				<Link to="/" className="rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 inline-block">Back to Point Blank</Link>
			</article>
		</main>
	);
}
