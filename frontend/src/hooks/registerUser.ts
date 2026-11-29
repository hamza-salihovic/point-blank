import {
	type AuthUser,
	type RegisterPayload,
} from "@pointblank/shared";

export async function registerUser(payload: RegisterPayload): Promise<AuthUser> {
	const response = await fetch("/api/auth/register", {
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
