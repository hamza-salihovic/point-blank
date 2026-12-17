import { apiKeyStatusSchema, issuedApiKeySchema, type ApiKeyStatus } from "@pointblank/shared";

const path = "/api/users/me/api-keys";

// Create key found an active key, probably made in another tab.
export class ApiKeyExistsError extends Error {}

async function request(method: "GET" | "POST" | "DELETE", query = "")
{
	const response = await fetch(path + query, { method, credentials: "include" });
	if (response.status === 409)
		throw new ApiKeyExistsError("An API key is already active");
	if (!response.ok)
		throw new Error(`API key request failed (${response.status})`);
	return response;
}

export async function fetchApiKeyStatus(): Promise<ApiKeyStatus>
{
	const response = await request("GET");
	return apiKeyStatusSchema.parse(await response.json());
}

// Only "replace" may overwrite an active key; the card confirms it first.
export async function issueApiKey(action: "create" | "replace"): Promise<string>
{
	const response = await request("POST", action === "create" ? "?create=only" : "");
	return issuedApiKeySchema.parse(await response.json()).key;
}

export async function revokeApiKey(): Promise<void>
{
	await request("DELETE");
}
