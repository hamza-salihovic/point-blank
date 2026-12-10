import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useNavigate } from "react-router-dom";
import { loginSchema, type LoginPayload } from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";

type LoginFieldErrors = Partial<Record<keyof LoginPayload, string>>;

export function Login() {
	const navigate = useNavigate();
	const { login } = useAuth();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
	const [pending, setPending] = useState(false);

	async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
		event.preventDefault();
		setError("");
		const result = loginSchema.safeParse({ email, password });
		if (!result.success) {
			const nextErrors: LoginFieldErrors = {};
			for (const issue of result.error.issues) {
				const field = issue.path[0];
				if ((field === "email" || field === "password") && !nextErrors[field]) {
					nextErrors[field] = issue.message;
				}
			}
			setFieldErrors(nextErrors);
			return;
		}

		setFieldErrors({});
		setPending(true);
		try {
			await login(result.data);
			navigate("/lobby");
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Login failed");
		} finally {
			setPending(false);
		}
	}

	return (
		<form
			noValidate
			onSubmit={handleSubmit}
		>
			<div>
				<label htmlFor="login-email">Email</label>
				<input id="login-email"
					autoComplete="email"
					type="email"
					value={email}
					onChange={(event) => {
						setEmail(event.target.value);
						setFieldErrors((prev) => ({ ...prev, email: undefined }));
						setError("");
					}}
					placeholder="email"
					aria-invalid={Boolean(fieldErrors.email)}
					aria-describedby={fieldErrors.email ? "login-email-error" : undefined}
				/>
				{fieldErrors.email && (
					<p id="login-email-error" role="alert">{fieldErrors.email}</p>
				)}
			</div>
			<div>
				<label htmlFor="login-password">Password</label>
				<input id="login-password"
					autoComplete="current-password"
					value={password}
					onChange={(event) => {
						setPassword(event.target.value);
						setFieldErrors((prev) => ({ ...prev, password: undefined }));
						setError("");
					}}
					placeholder="password"
					type="password"
					aria-invalid={Boolean(fieldErrors.password)}
					aria-describedby={fieldErrors.password ? "login-password-error" : undefined}
				/>
				{fieldErrors.password && (
					<p id="login-password-error" role="alert">{fieldErrors.password}</p>
				)}
			</div>
			<button type="submit" disabled={pending}>
				{pending ? "Logging in..." : "Log in"}
			</button>
			{error && <p role="alert">{error}</p>}
		</form>
	);
}
