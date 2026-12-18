import { publicUserSchema, type PublicUser } from "@pointblank/shared";

export async function fetchUser(id: string): Promise<PublicUser>
{
    const response = await fetch(`/api/users/${id}`);
    if (!response.ok)
        throw new Error(`Request failed ${response.status}`);
    return (publicUserSchema.parse(await response.json()));
}
