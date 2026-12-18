import { type MinimalUser } from "@pointblank/shared";

export async function fetchUsers(): Promise<MinimalUser[]> {
	const response = await fetch("/api/dev/users/");
	if (!response.ok){
		throw new Error(`Request failed ${response.status}`);
	}
	return (await response.json()) as MinimalUser[];
}
