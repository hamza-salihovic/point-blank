import {
	type AuthUser,
	type RegisterPayload,
} from "@pointblank/shared";
import { readApiError } from "./apiError";

export async function registerUser(payload: RegisterPayload): Promise<AuthUser> {
	let response: Response;
	try {
		response = await fetch("/api/auth/register", {
			method: "POST",
			credentials: "include",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
	} catch {
		throw new Error("Could not reach the server");
	}
	if (!response.ok) {
		throw new Error(await readApiError(response, "Registration failed"));
	}
	try {
		return (await response.json()) as AuthUser;
	} catch {
		throw new Error("Registration failed");
	}
}
