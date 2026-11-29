import { type AuthUser } from "@pointblank/shared";

export async function fetchMe(): Promise<AuthUser | null> {
    const response = await fetch("/api/auth/me", { credentials: "include" });
    if (response.status === 401) {
        return null;
    }
    if (!response.ok) {
        throw new Error(`Request failed ${response.status}`);
    }
    return (await response.json()) as AuthUser;
}