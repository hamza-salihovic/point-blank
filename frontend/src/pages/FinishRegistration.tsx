import { useEffect, useState, type SyntheticEvent } from "react";
import { usernameSchema } from "@pointblank/shared";
import { Alert } from "../components/ui/Alert";
import { Button, ButtonLink } from "../components/ui/Button";
import { FormField } from "../components/ui/FormField";
import { Logo } from "../components/ui/Logo";
import { usePageTitle } from "../hooks/usePageTitle";

export function FinishRegistration() {
	usePageTitle("Complete registration");
	const [username, setUsername] = useState("");
	const [formId, setFormId] = useState("");
	const [ready, setReady] = useState(false);
	const [error, setError] = useState("");
	const expired = "Your registration expired. Please start again.";

	useEffect(() => {
		const controller = new AbortController();
		fetch("/api/auth/42/pending", { signal: controller.signal })
			.then(async response => {
				if (!response.ok) return setError(expired);
				const form = await response.json();
				setUsername(form.username);
				setFormId(form.formId);
				setReady(true);
			})
			.catch(() => { if (!controller.signal.aborted) setError(expired); });
		return () => controller.abort();
	}, []);

	async function submit(event: SyntheticEvent<HTMLFormElement>) {
		event.preventDefault();
		const name = usernameSchema.safeParse(username);
		if (!name.success) return setError(name.error.issues[0].message);
		setReady(false);
		setError("");
		try {
			const response = await fetch("/api/auth/42/finish", {
				method: "POST", headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ username: name.data, formId }),
			});
			if (response.ok) return window.location.replace("/lobby");
			if (response.status !== 409) return setError(expired);
			setError("Username taken. Choose another one.");
		} catch {
			setError("Could not reach the server.");
		}
		setReady(true);
	}

	return <div className="m-auto w-full max-w-sm px-5 py-12">
		<Logo />
		<h1 className="mt-8 text-xl font-semibold">Complete your registration</h1>
		<form onSubmit={submit} className="mt-6 flex flex-col gap-4">
			<FormField label="Username" autoComplete="username" value={username} disabled={!ready}
				onChange={event => setUsername(event.target.value)} hint="3-20 characters: letters, numbers and underscores." />
			{error && <Alert variant="error">{error}</Alert>}
			<Button type="submit" disabled={!ready}>Create account</Button>
			<ButtonLink to="/register" variant="ghost">Back to registration</ButtonLink>
		</form>
	</div>;
}
