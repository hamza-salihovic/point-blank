import { Link } from "react-router-dom";
import { ButtonLink } from "../components/ui/Button";
import { Icon } from "../components/ui/Icon";
import { PageHeader } from "../components/ui/PageHeader";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { TEAM_CONTACT } from "../legal";
import { usePageTitle } from "../hooks/usePageTitle";

const h2Class = "pt-4 text-base font-medium text-ink";
const listClass = "list-disc space-y-1 pl-5";
const codeClass = "font-mono text-live-soft";

export function Terms()
{
	usePageTitle("Terms");

	return (
		<main className="mx-auto w-full max-w-2xl px-5 py-12">
			<article className="space-y-4 text-sm leading-6 text-muted">
				<PageHeader title="Terms of Service" action={<ThemeToggle />} />
				<p>Point Blank is a student project made at 42 Vienna. By creating an account or playing, you agree to these terms.</p>
				<h2 className={h2Class}>Who can use Point Blank</h2>
				<ul className={listClass}>
					<li>Anyone with an account can play. Creating an account is free.</li>
					<li>The site is a school project: it is not published on the internet and only runs where the project is set up, for example during its evaluation.</li>
				</ul>
				<h2 className={h2Class}>Your account</h2>
				<ul className={listClass}>
					<li>One account per person. Don't create accounts to get around a ban or to play against yourself.</li>
					<li>Keep your password, any API key and access to your 42 account to yourself. You are responsible for what happens with your account.</li>
					<li>Usernames are 3 to 20 characters: lowercase letters, digits and <code className={codeClass}>_</code>. Don't pick a name that insults others or pretends to be someone else.</li>
					<li>Avatars are shown to other players. Don't upload images that insult others, pretend to be someone else or that you don't have the right to use.</li>
					<li>Use an email address you are allowed to use.</li>
				</ul>
				<h2 className={h2Class}>Fair play</h2>
				<ul className={listClass}>
					<li>Play the game as it is meant to be played: no cheating, no scripts or bots playing for you, and no abusing bugs.</li>
					<li>If you find a bug, tell {TEAM_CONTACT} instead of using it.</li>
					<li>Treat other players with respect, in matches and in messages: no insults, harassment, threats or spam.</li>
					<li>Don't use the site to attack it or other players, or to get at data that isn't yours.</li>
				</ul>
				<h2 className={h2Class}>No warranty</h2>
				<p>Point Blank is a student project, provided as it is. It can have bugs, be offline or lose data at any time, and there is no guarantee that it works. Nobody is liable for problems caused by using it.</p>
				<h2 className={h2Class}>Breaking the rules</h2>
				<p>Accounts that break these terms can be suspended or removed, without warning.</p>
				<h2 className={h2Class}>Changes</h2>
				<p>These terms can change while the project is being developed. The current version is always on this page.</p>
				<h2 className={h2Class}>Questions</h2>
				<p>For questions about these terms, or to have your account removed, contact {TEAM_CONTACT}. How your data is handled is explained in the <Link to="/privacy" className="text-ink underline underline-offset-4">Privacy Policy</Link>.</p>
				<ButtonLink to="/" variant="secondary"><Icon name="arrow-left" />Back to Point Blank</ButtonLink>
			</article>
		</main>
	);
}
