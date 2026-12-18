import { friendDataSchema, minimalUserSchema, type FriendData, type MinimalUser } from "@pointblank/shared";
import { z } from "zod";
import { readApiError } from "./apiError";

// Every friends action answers with no body: only whether it worked matters
async function friendAction(method: "POST" | "DELETE", path: string): Promise<void>
{
    const response = await fetch(path, { method });
    if (!response.ok)
        throw new Error(await readApiError(response));
}

export async function fetchFriends(): Promise<FriendData>
{
    const response = await fetch("/api/friends");
    if (!response.ok)
        throw new Error(await readApiError(response));
    return (friendDataSchema.parse(await response.json()));
}

export async function searchUsers(search: string): Promise<MinimalUser[]>
{
    const response = await fetch(`/api/users?search=${encodeURIComponent(search)}`);
    if (!response.ok)
        throw new Error(await readApiError(response));
    return (z.array(minimalUserSchema).parse(await response.json()));
}

export const sendFriendRequest = (id: string) => friendAction("POST", `/api/friends/${id}`);
export const acceptFriendRequest = (id: string) => friendAction("POST", `/api/friends/${id}/accept`);
// Decline, cancel and remove are one endpoint: it deletes any relationship that isn't a block
export const removeFriend = (id: string) => friendAction("DELETE", `/api/friends/${id}`);

// Blocking a non-friend generates no socket event. Refresh any open presence views.
export const blockChanges = new EventTarget();

async function changeBlock(method: "POST" | "DELETE", id: string)
{
    await friendAction(method, `/api/friends/${id}/block`);
    blockChanges.dispatchEvent(new Event("change"));
}

export const blockUser = (id: string) => changeBlock("POST", id);
export const unblockUser = (id: string) => changeBlock("DELETE", id);
