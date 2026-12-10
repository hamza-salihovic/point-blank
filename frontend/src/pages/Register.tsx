import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useNavigate } from "react-router-dom";
import { registerSchema, type RegisterPayload } from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";

type RegisterFieldErrors = Partial<Record<keyof RegisterPayload, string>>;

export function Register() {
	const navigate = useNavigate();
	const { register } = useAuth();
	const [username, setUsername] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");
	const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});
	const [pending, setPending] = useState(false);

	async function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
		event.preventDefault();
		setError("");
		const result = registerSchema.safeParse({ username, email, password });
		if (!result.success) {
			const nextErrors: RegisterFieldErrors = {};
			for (const issue of result.error.issues) {
				const field = issue.path[0];
				if (
					(field === "username" || field === "email" || field === "password") &&
					!nextErrors[field]
				) {
					nextErrors[field] = issue.message;
				}
			}
			setFieldErrors(nextErrors);
			return;
		}

		setFieldErrors({});
		setPending(true);
		try {
			await register(result.data);
			navigate("/lobby");
		} catch (caught) {
			setError(caught instanceof Error ? caught.message : "Registration failed");
		} finally {
			setPending(false);
		}
	}

	return (
		<div>
			<form
				noValidate
				onSubmit={handleSubmit}
			>
				<div>
					<label htmlFor="register-username">Username</label>
					<input id="register-username"
						autoComplete="username"
						value={username}
						onChange={(event) => {
							setUsername(event.target.value)
							setFieldErrors((prev) => ({ ...prev, username: undefined }));
							setError("");
						}}
						placeholder="username"
						aria-invalid={Boolean(fieldErrors.username)}
						aria-describedby={fieldErrors.username ? "register-username-error" : undefined}
					/>
					{fieldErrors.username && (
						<p id="register-username-error" role="alert">{fieldErrors.username}</p>
					)}
				</div>
				<div>
					<label htmlFor="register-email">Email</label>
					<input id="register-email"
						autoComplete="email"
						type="email"
						value={email}
						onChange={(event) => {
							setEmail(event.target.value)
							setFieldErrors((prev) => ({ ...prev, email: undefined }));
							setError("");
						}}
						placeholder="email"
						aria-invalid={Boolean(fieldErrors.email)}
						aria-describedby={fieldErrors.email ? "register-email-error" : undefined}
					/>
					{fieldErrors.email && (
						<p id="register-email-error" role="alert">{fieldErrors.email}</p>
					)}
				</div>
				<div>
					<label htmlFor="register-password">Password</label>
					<input id="register-password"
						autoComplete="new-password"
						value={password}
						onChange={(event) => {
							setPassword(event.target.value)
							setFieldErrors((prev) => ({...prev,  password: undefined}));
							setError("");
						}}
						placeholder="password"
						type="password"
						aria-invalid={Boolean(fieldErrors.password)}
						aria-describedby={fieldErrors.password ? "register-password-error" : undefined}
					/>
					{fieldErrors.password && (
						<p id="register-password-error" role="alert">{fieldErrors.password}</p>
					)}
				</div>
				<button type="submit" disabled={pending}>
					{pending ? "Registering..." : "Register"}
				</button>
				{error && <p role="alert">{error}</p>}
			</form>
		</div>
	);
}
