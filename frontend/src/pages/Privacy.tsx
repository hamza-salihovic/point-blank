import { CHAT_CONVERSATION_CAP, CHAT_RETENTION_DAYS } from "@pointblank/shared";
import { ButtonLink } from "../components/ui/Button";
import { Icon } from "../components/ui/Icon";
import { PageHeader } from "../components/ui/PageHeader";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { TEAM_CONTACT } from "../legal";
import { usePageTitle } from "../hooks/usePageTitle";

const h2Class = "pt-4 text-base font-medium text-ink";
const h3Class = "font-medium text-ink";
const listClass = "list-disc space-y-1 pl-5";
const codeClass = "font-mono text-live-soft";

export function Privacy()
{
	usePageTitle("Privacy");

	return (
		<main className="mx-auto w-full max-w-2xl px-5 py-12">
			<article className="space-y-4 text-sm leading-6 text-muted">
				<PageHeader title="Privacy Policy" action={<ThemeToggle />} />
				<p>Point Blank is a student project made at 42 Vienna. It is not a commercial service and is not published on the internet. This page explains which data the site stores, why, and for how long.</p>
				<h2 className={h2Class}>What we store and why</h2>
				<h3 className={h3Class}>Your account</h3>
				<ul className={listClass}>
					<li>Your username, so other players can find you, and your email address, which is used to identify your account, prevent duplicate registrations and log you in.</li>
					<li>If you choose a password, we never store it in readable form. Only a one-way hash (bcrypt), from which the password can't be recovered.</li>
					<li>If you use 42, we store your 42 user ID. Registration uses your 42 email and suggests your login as a username. We discard the 42 access token after fetching your profile.</li>
					<li>An avatar, if you set one.</li>
					<li>If you create an API key, we link its one-way hash, creation time and any revocation time to your account. We show the key only once. Anyone with the key can look up players, read your friends, requests and blocked players, send or accept friend requests, remove friends or cancel requests, and rename your account.</li>
					<li>When your account was created and last changed, and when you were last online.</li>
				</ul>
				<h3 className={h3Class}>Your games</h3>
				<ul className={listClass}>
					<li>The matches you play.</li>
					<li>Who played, who won and when the match started and ended.</li>
					<li>Your statistics, games won and lost, shots fired and time played.</li>
					<li>A replay file for each match, storing the seed, both players' user IDs, who won and each shot taken in every round.</li>
				</ul>
				<h3 className={h3Class}>Your friends and messages</h3>
				<ul className={listClass}>
					<li>Friend requests, friendships and the users you have blocked.</li>
					<li>Your direct messages, read timestamps for read receipts, and automatic match start and end notifications stored in your conversations, so the history stays persistent for you.</li>
				</ul>
				<h2 className={h2Class}>Cookies and local storage</h2>
				<p>
					The session cookie is <code className={codeClass}>access_token</code>. It keeps you logged in for 24 hours after you log in. Without it, signed-in features can't work, and we do not need your consent.
					The cookie can't be read by scripts on the page <code className={codeClass}>(HttpOnly)</code>, is only sent over an encrypted connection <code className={codeClass}>(Secure)</code> and is only sent with same-site requests <code className={codeClass}>(SameSite=Lax)</code>. Logging out removes it.
					When you use 42, a temporary secure cookie <code className={codeClass}>(__Host-42-flow)</code> matches your browser to the authorization request. This cookie and pending registration details expire after ten minutes.
					If you choose a light or dark theme, your browser stores that preference in local storage <code className={codeClass}>(pointblank-theme)</code> until you change it or clear site data. We don't send it to the server.
				</p>
				<h2 className={h2Class}>How long do we keep it?</h2>
				<p>
					Direct messages and match notifications are deleted automatically after {CHAT_RETENTION_DAYS} days. Each conversation keeps only its newest {CHAT_CONVERSATION_CAP} messages, older ones are deleted.
					Match entries and their replay files are deleted during server startup once they are older than 30 days. Your profile, avatar, API key record, friendships and statistics are kept as long as your account exists.
					Logging out leaves your API key active. You can revoke it at any time. Creating a new key replaces the old key and its record. Deleting your account removes the record.
					When the account is deleted, all its direct messages (sent and received), its friendships and its statistics are deleted with it. Past matches stay in the other player's history, but without your name. Replay files from the last 30 days still contain your user ID until they are deleted.
				</p>
				<h2 className={h2Class}>Where it is stored and who can see it</h2>
				<p>
					We store avatars and match replay files as files, and other account data in PostgreSQL on the computer running this project. We never sell your data. Choosing 42 takes you to its authorization page and lets our server request your profile.
					Signed-in players can see your username, your user ID, your avatar, your current status (online, in a game or offline) and, when you are offline, when you were last online. Blocking hides this information in both directions, and friends also receive live status updates. They can also see your recent match history, statistics, achievements and, for the top players, your username on the leaderboards. Anyone with an API key can look up a player's ID, username and avatar path.
					Your email address is not shown to other players. Direct messages are visible only to you and the other participant, who also sees when you read them.
				</p>
				<h2 className={h2Class}>Deleting your account</h2>
				<p>This site has no button to delete your account yet. To have your account and its data deleted, contact {TEAM_CONTACT}. We also delete your avatar file and any match replay files that contain your user ID.</p>
				<ButtonLink to="/" variant="secondary"><Icon name="arrow-left" />Back to Point Blank</ButtonLink>
			</article>
		</main>
	);
}
