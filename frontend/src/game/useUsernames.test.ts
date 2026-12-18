// @vitest-environment jsdom
import type { PublicUser } from "@pointblank/shared";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchUser } from "../hooks/fetchUser";
import { useUsernames } from "./useUsernames";

vi.mock("../hooks/fetchUser");

const OFFLINE = { status: "OFFLINE", lastOnline: null } as const;
const alice: PublicUser = { id: "11111111-1111-4111-8111-111111111111", username: "alice", avatarUrl: null, presence: OFFLINE };
const bob: PublicUser = { id: "22222222-2222-4222-8222-222222222222", username: "bob", avatarUrl: null, presence: OFFLINE };
const lookup = vi.mocked(fetchUser);

afterEach(() => {
    cleanup();
    lookup.mockReset();
});

describe("useUsernames", () => {
    it("shows the CPU immediately and requests only the human profile", async () => {
        lookup.mockResolvedValue(alice);
        const { result } = renderHook(() => useUsernames([alice.id, "bot:normal"]));

        expect(lookup.mock.calls).toEqual([[alice.id]]);
        expect(result.current["bot:normal"]).toBe("CPU (Normal)");
        await waitFor(() => expect(result.current).toEqual({ [alice.id]: "alice", "bot:normal": "CPU (Normal)" }));
    });

    it("keeps the CPU label if the human profile request fails", async () => {
        let rejectAlice!: (error: Error) => void;
        lookup.mockReturnValue(new Promise((_, reject) => { rejectAlice = reject; }));
        const { result } = renderHook(() => useUsernames([alice.id, "bot:normal"]));

        await act(async () => { rejectAlice(new Error("Profile unavailable")); });
        expect(result.current).toEqual({ "bot:normal": "CPU (Normal)" });
    });

    it("keeps the other human's name when one profile request fails", async () => {
        lookup.mockResolvedValueOnce(alice).mockRejectedValueOnce(new Error("Profile unavailable"));
        const { result } = renderHook(() => useUsernames([alice.id, bob.id]));

        await waitFor(() => expect(result.current).toEqual({ [alice.id]: "alice" }));
    });

    it("ignores late responses from a previous room", async () => {
        let resolveAlice!: (user: PublicUser) => void;
        const pending = new Promise<PublicUser>((resolve) => { resolveAlice = resolve; });
        lookup.mockImplementation((id) => id === alice.id ? pending : Promise.resolve(bob));
        const { result, rerender } = renderHook((ids) => useUsernames(ids), { initialProps: [alice.id, "bot:normal"] });

        rerender([bob.id, "bot:hard"]);
        await waitFor(() => expect(result.current[bob.id]).toBe("bob"));
        await act(async () => { resolveAlice(alice); });
        expect(result.current).toEqual({ [bob.id]: "bob", "bot:hard": "CPU (Hard)" });
    });

    it("drops names when the roster is cleared", async () => {
        lookup.mockResolvedValue(alice);
        const { result, rerender } = renderHook((ids: string[]) => useUsernames(ids), { initialProps: [alice.id] });
        await waitFor(() => expect(result.current[alice.id]).toBe("alice"));

        rerender([]);
        expect(result.current).toEqual({});
    });
});
