import {
	authUserSchema,
	avatarUserSchema,
	matchEntrySchema,
	publicUserSchema,
	userExtendedStatsSchema,
	type AuthUser,
	type AvatarUser,
	type MatchEntry,
	type PublicUser,
	type UpdateProfilePayload,
	type UserExtendedStats,
} from "@pointblank/shared";
import { readApiError } from "./apiError";

export async function fetchProfile(handle: string): Promise<PublicUser | null>
{
	const response = await fetch(`/api/users/${encodeURIComponent(handle)}`, { credentials: "include" });
	// The handle is a user id or a username. 400 is a malformed one, 404 an unknown one; both mean there is no profile to show
	if (response.status === 400 || response.status === 404)
		return null;
	if (!response.ok)
		throw new Error(await readApiError(response));
	return publicUserSchema.parse(await response.json());
}

export async function updateProfile(payload: UpdateProfilePayload): Promise<AuthUser>
{
	const response = await fetch("/api/users/me", {
		method: "PATCH",
		credentials: "include",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(payload),
	});
	if (!response.ok)
		throw new Error(await readApiError(response));
	return authUserSchema.parse(await response.json());
}

export async function uploadAvatar(file: File): Promise<AvatarUser>
{
	const body = new FormData();
	body.append("avatar", file);
	const response = await fetch("/api/users/me/avatar", { method: "POST", credentials: "include", body });
	if (!response.ok)
		throw new Error(await readApiError(response));
	return avatarUserSchema.parse(await response.json());
}

export async function fetchStats(id: string): Promise<UserExtendedStats>
{
	const response = await fetch(`/api/users/${id}/stats`, { credentials: "include" });
	if (!response.ok)
		throw new Error(await readApiError(response));
	return userExtendedStatsSchema.parse(await response.json());
}

// Newest first, at most MATCH_HISTORY_SIZE
export async function fetchMatches(id: string): Promise<MatchEntry[]>
{
	const response = await fetch(`/api/users/${id}/matches`, { credentials: "include" });
	if (!response.ok)
		throw new Error(await readApiError(response));
	return matchEntrySchema.array().parse(await response.json());
}
