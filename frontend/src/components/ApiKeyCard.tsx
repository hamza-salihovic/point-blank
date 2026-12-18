import { useEffect, useState } from "react";
import type { ApiKeyStatus } from "@pointblank/shared";
import { ApiKeyExistsError, fetchApiKeyStatus, issueApiKey, revokeApiKey } from "../hooks/apiKeys";
import { Alert } from "./ui/Alert";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";
import { FormField } from "./ui/FormField";

function NewKey({ secret, onHide }: { secret: string; onHide: () => void })
{
	const [copy, setCopy] = useState<"idle" | "copying" | "copied" | "blocked">("idle");

	async function copyKey()
	{
		setCopy("copying");
		try
		{
			await navigator.clipboard.writeText(secret);
			setCopy("copied");
		}
		catch
		{
			setCopy("blocked");
		}
	}

	return (
		<>
			<Alert>Save this key somewhere safe now. It won’t be shown again.</Alert>
			<div className="flex flex-wrap items-end gap-2">
				<FormField
					label="Your new API key"
					className="min-w-0 flex-auto"
					value={secret}
					readOnly
					autoComplete="off"
					spellCheck={false}
					autoFocus
					onFocus={(event) => event.currentTarget.select()}
				/>
				<Button disabled={copy === "copying"} onClick={copyKey}>Copy</Button>
				<Button variant="secondary" disabled={copy === "copying"} onClick={onHide}>Hide key</Button>
			</div>
			{copy === "copied" && <Alert variant="success">Key copied.</Alert>}
			{copy === "blocked" && <Alert variant="error">Could not copy. Select the key and copy it manually.</Alert>}
		</>
	);
}

type State =
	| { kind: "loading" }
	| { kind: "failed"; message: string }
	| { kind: "ready"; status: ApiKeyStatus }
	| { kind: "created"; secret: string };

export function ApiKeyCard()
{
	const [state, setState] = useState<State>({ kind: "loading" });
	const [busy, setBusy] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	const loading = state.kind === "loading";

	useEffect(() =>
	{
		if (!loading)
			return;
		let active = true;
		fetchApiKeyStatus()
			.then((status) =>
			{
				if (active)
					setState({ kind: "ready", status });
			})
			.catch(() =>
			{
				if (active)
					setState({ kind: "failed", message: "Could not load your API key status." });
			});
		return () => { active = false; };
	}, [loading]);

	async function changeKey(action: "create" | "replace" | "revoke")
	{
		if (action === "replace" && !window.confirm("Replace your API key? The current key will stop working immediately."))
			return;
		if (action === "revoke" && !window.confirm("Revoke your API key? It will stop working immediately."))
			return;

		setBusy(true);
		setNotice(null);
		try
		{
			if (action === "revoke")
			{
				await revokeApiKey();
				setState({ kind: "ready", status: { createdAt: null } });
			}
			else
				setState({ kind: "created", secret: await issueApiKey(action) });
		}
		catch (error)
		{
			if (error instanceof ApiKeyExistsError)
			{
				// The server kept the active key; show it so replacing goes through the confirmation.
				setNotice("You already have an active key. Use Replace key to get a new one.");
				setState({ kind: "loading" });
			}
			else
			{
				// The server may have committed the change before the response was lost.
				// Retry the status check, never the mutation.
				setState({ kind: "failed", message: `Could not confirm the request to ${action} your API key.` });
			}
		}
		finally
		{
			setBusy(false);
		}
	}

	return (
		<Card className="mt-8 space-y-3">
			<h2 className="text-sm font-medium text-ink">API key</h2>
			{loading && <p className="text-sm text-muted">Checking key status…</p>}
			{state.kind === "failed" && (
				<>
					<Alert variant="error">{state.message}</Alert>
					<Button variant="secondary" onClick={() => setState({ kind: "loading" })}>Check key status</Button>
				</>
			)}
			{state.kind === "created" && (
				<NewKey secret={state.secret} onHide={() => setState({ kind: "loading" })} />
			)}
			{state.kind === "ready" && (
				<>
					{notice !== null && state.status.createdAt !== null && <Alert>{notice}</Alert>}
					<p className="text-sm text-muted">
						An API key lets scripts use the <a className="text-ink underline" href="/api/public/docs">public API</a> on your behalf.
					</p>
					{state.status.createdAt === null ? (
						<Button disabled={busy} onClick={() => changeKey("create")}>Create key</Button>
					) : (
						<div className="flex flex-wrap items-center gap-2">
							<p className="mr-auto text-sm text-ink">
								Created <time dateTime={state.status.createdAt}>{new Date(state.status.createdAt).toLocaleString()}</time>
							</p>
							<Button variant="secondary" disabled={busy} onClick={() => changeKey("replace")}>Replace key</Button>
							<Button variant="ghost" disabled={busy} onClick={() => changeKey("revoke")}>Revoke</Button>
						</div>
					)}
				</>
			)}
		</Card>
	);
}
