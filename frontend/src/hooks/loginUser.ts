import { type AuthUser, type LoginPayload } from "@pointblank/shared";
import { readApiError } from "./apiError";

export async function loginUser(payload: LoginPayload): Promise<AuthUser> {
	let response: Response;
	try {
		response = await fetch("/api/auth/login", {
			method: "POST",
			credentials: "include",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(payload),
		});
	} catch {
		throw new Error("Could not reach the server");
	}
	if (!response.ok) {
		throw new Error(await readApiError(response, "Login failed"));
	}
	try {
		return (await response.json()) as AuthUser;
	} catch {
		throw new Error("Login failed");
	}
}
