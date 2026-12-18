
export async function logoutUser(): Promise<void>{
	const response = await fetch("/api/auth/logout", {
		method: "POST",
		credentials: "include",
	});
	if (!response.ok){
		throw new Error(`Request failed ${response.status}`);
	}
}