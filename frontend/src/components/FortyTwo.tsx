import { useState, type SyntheticEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useFortyTwo } from "../hooks/useFortyTwo";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { FormField } from "./ui/FormField";

export function FortyTwoMessage() {
	const [params] = useSearchParams();
	switch (params.get("oauth")) {
		case "linked": return <Alert variant="success">42 account linked.</Alert>;
		case "exists": return <Alert variant="error">Account already registered. Log in first to link 42 in Edit profile.</Alert>;
		case "unknown": return <Alert variant="error">No account linked. Register with 42 or log in with your password to link it.</Alert>;
		case "expired": return <Alert variant="error">Your 42 request expired. Please start again.</Alert>;
		case "failed": return <Alert variant="error">Could not complete authorization with 42. Please try again.</Alert>;
		default: return null;
	}
}

export function FortyTwoLogin({ kind }: { kind: "login" | "register" }) {
	const status = useFortyTwo();
	return <div className="mt-4">
		<FortyTwoMessage />
		{status?.origin === window.location.origin && <FortyTwoButton kind={kind} />}
	</div>;
}

export function FortyTwoButton({ kind }: { kind: "login" | "register" | "link" }) {
	const [password, setPassword] = useState("");
	const [pending, setPending] = useState(false);
	const [error, setError] = useState("");
	const link = kind === "link";
	const label = link ? "Link 42 account" : kind === "login" ? "Log in with 42" : "Register with 42";

	async function start(event: SyntheticEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		setError("");
		try {
			const response = await fetch(link ? "/api/auth/42/link" : "/api/auth/42/start", {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify(link ? { password } : { kind }),
			});
			if (!response.ok) {
				setError(response.status === 401 ? "Check your password and try again." :
					response.status === 429 ? "Too many attempts. Try again in a minute." : "Could not start 42 authorization.");
				return;
			}
			window.location.assign((await response.json()).url);
		} catch {
			setError("Could not reach the server.");
		} finally {
			setPassword("");
			setPending(false);
		}
	}

	return <form method="post" onSubmit={start} className="mt-4 flex flex-col gap-3">
		{link && <FormField label="Confirm password to link 42" type="password" autoComplete="current-password"
			required value={password} onChange={event => setPassword(event.target.value)} />}
		{error && <Alert variant="error">{error}</Alert>}
		<Button type="submit" variant="secondary" disabled={pending}>{pending ? "Connecting..." : label}</Button>
	</form>;
}
