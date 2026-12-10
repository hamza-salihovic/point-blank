import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function Register()
{
	const navigate = useNavigate();
	const { register } = useAuth();
	const [username, setUsername] = useState("");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState("");

	async function handleSubmit(event: SyntheticEvent<HTMLFormElement>)
	{
		event.preventDefault();
		try {
			await register({ username, email, password });
			navigate("/lobby");
		} catch {
			setError("Registration failed");
		}
	}

	return (
		<div>
			<form onSubmit={handleSubmit} >
				<input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="username" />
				<input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" />
				<input value={password} onChange={(e) => setPassword(e.target.value)} placeholder="password" type="password" />
				<button type="submit">Register</button>
				<p>{error}</p>
			</form>
		</div>
	);
}
