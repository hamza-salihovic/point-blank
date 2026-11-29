import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useNavigate } from "react-router-dom";
import { loginUser } from "../hooks/loginUser";

export function Login()
{
	const navigate = useNavigate();
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");

	async function handleSubmit(event: SyntheticEvent<HTMLFormElement>)
	{
		event.preventDefault();
		try {
			await loginUser({ email, password });
			navigate("/lobby");
		} catch {
			setError("Login failed");
		}
	}

	return (
		<form onSubmit={handleSubmit}>
			<input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" />
			<input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" type="password" />
			<button type="submit">Log in</button>
			<p>{error}</p>
		</form>
	);
}
