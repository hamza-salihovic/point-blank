// @vitest-environment jsdom
import { AVATAR_MAX_BYTES } from "@pointblank/shared";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "./auth/AuthContext";
import { AuthProvider } from "./auth/AuthProvider";
import { Profile } from "./pages/Profile";

const ID = "33333333-3333-4333-8333-333333333333";
const PASSWORD = "correct password";
const AVATAR_URL = "/api/users/avatars/new.webp";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

let account = { username: "alice", email: "alice@example.com", avatarUrl: null as string | null };
let patches: unknown[] = [];

const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
{
    const { username, email, avatarUrl } = account;
    if (url === "/api/auth/session")
        return json({ id: ID, username, email });
    if (url === "/api/users/me")
    {
        const body = JSON.parse(String(init?.body));
        patches.push(body);
        if (body.username === "bob")
            return json({ message: "Username or email is already taken" }, 409);
        if (body.email !== undefined && body.currentPassword !== PASSWORD)
            return json({ message: "Enter your current password to change your email" }, 400);
        account = { ...account, username: body.username ?? username, email: body.email ?? email };
        return json({ id: ID, username: account.username, email: account.email });
    }
    if (url === "/api/users/me/api-keys")
        return json({ createdAt: null });
    if (url === "/api/users/me/avatar")
    {
        account = { ...account, avatarUrl: AVATAR_URL };
        return json({ id: ID, username, avatarUrl: AVATAR_URL });
    }
    if (url === `/api/users/${username}`)
        return json({ id: ID, username, avatarUrl, presence: { status: "ONLINE", lastOnline: null } });
    if (url.endsWith("/matches"))
        return json([]);
    return json({ message: "Unknown user" }, 404);
});

// Like ProtectedRoute, waits for the session. The output shows what the header and the URL would
function Page()
{
    const { user, loading } = useAuth();
    const { pathname } = useLocation();
    if (loading)
        return null;
    return (
        <>
            <output aria-label="state">{`${user?.username} ${pathname}`}</output>
            <Routes>
                <Route path="/profile/:handle" element={<Profile />} />
            </Routes>
        </>
    );
}

async function openEditor()
{
    const view = render(<AuthProvider><MemoryRouter initialEntries={["/profile/alice"]}><Page /></MemoryRouter></AuthProvider>);
    fireEvent.click(await screen.findByRole("button", { name: "Edit profile" }));
    return view;
}

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));
const pick = (file: File) => fireEvent.change(screen.getByLabelText("Avatar image"), { target: { files: [file] } });

beforeEach(() =>
{
    account = { username: "alice", email: "alice@example.com", avatarUrl: null };
    patches = [];
    fetchMock.mockClear();
    vi.stubGlobal("fetch", fetchMock);
});

afterEach(() =>
{
    cleanup();
    vi.unstubAllGlobals();
});

describe("editing your own profile", () => {
    it("changes the username here, in the session and in the URL, without a password", async () => {
        await openEditor();
        type("Username", "Alice_2");
        expect(screen.queryByLabelText("Current password")).toBeNull();
        save();
        expect(await screen.findByRole("heading", { name: "alice_2" })).toBeTruthy();
        expect(screen.getByLabelText("state").textContent).toBe("alice_2 /profile/alice_2");
        expect(patches).toEqual([{ username: "alice_2" }]);
        expect(fetchMock.mock.calls.some(([url]) => url === "/api/friends")).toBe(false);
    });

    it("asks for the current password to change the email", async () => {
        await openEditor();
        type("Email", "new@example.com");
        save();
        expect(await screen.findByText("Enter your current password to change your email")).toBeTruthy();
        expect(patches).toEqual([]);

        type("Current password", "wrong");
        save();
        await waitFor(() => expect(patches).toHaveLength(1));
        expect(await screen.findByText("Enter your current password to change your email")).toBeTruthy();

        type("Current password", PASSWORD);
        save();
        expect(await screen.findByText("new@example.com")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
        expect(patches.at(-1)).toEqual({ email: "new@example.com", currentPassword: PASSWORD });
    });

    it("keeps the form open when the username is taken", async () => {
        await openEditor();
        type("Username", "bob");
        save();
        expect(await screen.findByText("Username or email is already taken")).toBeTruthy();
        expect(screen.getByLabelText("state").textContent).toBe("alice /profile/alice");
        expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    });

    it("sends nothing when nothing changed or a field is invalid", async () => {
        await openEditor();
        type("Username", "a b");
        save();
        expect(await screen.findByText("Only letters, numbers and _")).toBeTruthy();
        type("Username", "alice");
        save();
        expect(await screen.findByRole("button", { name: "Edit profile" })).toBeTruthy();
        expect(patches).toEqual([]);
    });

    it("shows an uploaded avatar right away and keeps the form open", async () => {
        const { container } = await openEditor();
        type("Username", "half_typed");
        pick(new File(["x"], "me.png", { type: "image/png" }));
        await waitFor(() => expect(container.querySelector("img")?.getAttribute("src")).toBe(AVATAR_URL));
        expect(screen.getByLabelText<HTMLInputElement>("Username").value).toBe("half_typed");
        const upload = fetchMock.mock.calls.find(([url]) => url === "/api/users/me/avatar");
        expect((upload?.[1]?.body as FormData).get("avatar")).toBeInstanceOf(File);
    });

    it.each([
        ["another file type", new File(["x"], "me.gif", { type: "image/gif" }), /Pick a PNG/],
        ["a file that is too big", new File([new Uint8Array(AVATAR_MAX_BYTES + 1)], "me.png", { type: "image/png" }), /at most 2 MB/],
    ])("refuses %s before uploading", async (_label, file, message) => {
        await openEditor();
        pick(file);
        expect(await screen.findByText(message)).toBeTruthy();
        expect(fetchMock.mock.calls.some(([url]) => url === "/api/users/me/avatar")).toBe(false);
    });
});
