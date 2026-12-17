import { FortyTwoLogin } from "../components/FortyTwo";
import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useNavigate } from "react-router-dom";
import { registerSchema, type RegisterPayload } from "@pointblank/shared";
import { useAuth } from "../auth/AuthContext";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { FormField } from "../components/ui/FormField";
import { Logo } from "../components/ui/Logo";
import { ThemeToggle } from "../components/ui/ThemeToggle";
import { usePageTitle } from "../hooks/usePageTitle";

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
	usePageTitle("Register");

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
		<div className="relative flex flex-1 items-center justify-center px-5 py-12">
			<div className="absolute right-5 top-5">
				<ThemeToggle />
			</div>
			<div className="w-full max-w-sm">
				<Logo />
				<h1 className="mt-8 text-xl font-semibold tracking-tight">Register</h1>

				<form noValidate onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
					<FormField
						id="register-username"
						label="Username"
						autoComplete="username"
						value={username}
						onChange={(event) => {
							setUsername(event.target.value);
							setFieldErrors((prev) => ({ ...prev, username: undefined }));
							setError("");
						}}
						placeholder="username"
						hint="3-20 characters: letters, numbers and underscores."
						error={fieldErrors.username}
					/>
					<FormField
						id="register-email"
						label="Email"
						autoComplete="email"
						type="email"
						value={email}
						onChange={(event) => {
							setEmail(event.target.value);
							setFieldErrors((prev) => ({ ...prev, email: undefined }));
							setError("");
						}}
						placeholder="email"
						error={fieldErrors.email}
					/>
					<FormField
						id="register-password"
						label="Password"
						autoComplete="new-password"
						value={password}
						onChange={(event) => {
							setPassword(event.target.value);
							setFieldErrors((prev) => ({ ...prev, password: undefined }));
							setError("");
						}}
						placeholder="password"
						type="password"
						error={fieldErrors.password}
					/>
					{error && <Alert variant="error">{error}</Alert>}
					<Button type="submit" full disabled={pending}>
						{pending ? "Registering..." : "Register"}
					</Button>
				</form>
				<FortyTwoLogin kind="register" />
			</div>
		</div>
	);
}
