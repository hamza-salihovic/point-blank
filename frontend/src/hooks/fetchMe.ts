import { type AuthUser } from "@pointblank/shared";

export async function fetchMe(): Promise<AuthUser | null> {
    const response = await fetch("/api/auth/session", { credentials: "include" });
    if (response.status === 204) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`Request failed ${response.status}`);
    }
    return (await response.json()) as AuthUser;
}
