import { chatMessageSchema, type ChatMessagePayload } from "@pointblank/shared";
import { z } from "zod";
import { readApiError } from "./apiError";

// One page of a conversation, newest first; before is the oldest message id already shown
export async function fetchChatHistory(partnerId: string, before?: string): Promise<ChatMessagePayload[]>
{
    const query = before !== undefined ? `?before=${encodeURIComponent(before)}` : "";
    const response = await fetch(`/api/chat/${partnerId}${query}`);
    if (!response.ok)
        throw new Error(await readApiError(response));
    return (z.array(chatMessageSchema).parse(await response.json()));
}
