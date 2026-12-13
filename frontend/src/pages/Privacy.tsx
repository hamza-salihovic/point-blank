import { Link } from "react-router-dom";
import { TEAM_CONTACT } from "../legal";
import { CHAT_CONVERSATION_CAP, CHAT_RETENTION_DAYS } from "@pointblank/shared";

export function Privacy()
{
	return (
		<main className="grow bg-zinc-950 p-4 text-zinc-100">
			<article className="mx-auto max-w-prose space-y-4">
				<h1 className="text-3xl font-bold">Privacy Policy</h1>
				<p>Point Blank is a student project made at 42 Vienna. It is not a commercial service and is not published on the internet. This page explains which data the site stores, why, and for how long.</p>
				<h2 className="pt-4 text-xl font-bold">What we store and why</h2>
				<h3 className="font-bold">Your account</h3>
				<ul className="list-disc space-y-1 pl-6">
					<li>Your username, so other players can find you, and your email address, which is only used to log in.</li>
					<li>Your password, but never in readable form. Only a one-way hash (bcrypt), from which the password can't be recovered.</li>
					<li>An avatar, if you set one.</li>
					<li>When your account was created and last changed, and when you were last online.</li>
				</ul>
				<h3 className="font-bold">Your games</h3>
				<ul className="list-disc space-y-1 pl-6">
					<li>The matches you play.</li>
					<li>Who played, who won and when the match started and ended.</li>
					<li>Your statistics, games won and lost, shots fired and time played.</li>
				</ul>
				<h3 className="font-bold">Your friends and messages</h3>
				<ul className="list-disc space-y-1 pl-6">
					<li>Friend requests, friendships and the users you have blocked.</li>
					<li>Your direct messages, so the history stays persistent for you.</li>
				</ul>
				<h2 className="pt-4 text-xl font-bold">Cookies</h2>
					<p>This site uses exactly one cookie, <code className="text-cyan-400">(access_token)</code>. It keeps you logged in for 24 hours after you log in. Without it the site can't work and we do not need your consent.
						The cookie can't be read by scripts on the page <code className="text-cyan-400">(HttpOnly)</code> and is only sent over an encrypted connection <code className="text-cyan-400">(Secure)</code>. Logging out removes it.
						There are no other cookies. No tracking, no analytics, no advertising and nothing from third parties.
					</p>
				<h2 className="pt-4 text-xl font-bold">How long do we keep it?</h2>
					<p>Direct messages are deleted automatically after {CHAT_RETENTION_DAYS} days. Each conversation keeps only its newest {CHAT_CONVERSATION_CAP} messages, older ones are deleted.
						Everything else is kept as long as your account exists.
						When the account is deleted, all its direct messages (sent and received), its friendships and its statistics are deleted with it. Past matches stay in the other player's history, but without your name.
					</p>
				<h2 className="pt-4 text-xl font-bold">Where it is stored and who can see it</h2>
					<p>All data is stored in this project's own PostgreSQL database, on the computer the project runs on. It is never sold or passed on and the site loads nothing from other servers. No external fonts, scripts or services.
						Other players can see your username, your avatar and your game results. Your email address and your messages to other people are not shown to anyone else.
					</p>
				<h2 className="pt-4 text-xl font-bold">Deleting your account</h2>
					<p>This site has no button to delete your account yet. To have your account and its data deleted, contact {TEAM_CONTACT}.</p>
				<Link to="/" className="rounded-lg border border-zinc-600 px-4 py-2 font-bold hover:bg-zinc-800 inline-block">Back to Point Blank</Link>
			</article>
		</main>
	);
}
