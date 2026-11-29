import { type AuthUser, type LoginPayload } from "@pointblank/shared";

export async function loginUser(payload: LoginPayload): Promise<AuthUser> {
	const response = await fetch("/api/auth/login", {
		method: "POST",
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	if (!response.ok) {
		throw new Error(`Request failed ${response.status}`);
	}
	return (await response.json()) as AuthUser;
}
