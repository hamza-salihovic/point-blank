import { formatGameInvite, GAME_INVITE_PREFIX, parseGameInvite } from "@pointblank/shared";
import { describe, expect, it } from "vitest";

describe("game invite messages (#35)", () => {
    it("reads back the room id it wrote", () => {
        expect(parseGameInvite(formatGameInvite("inv-0123456789ab"))).toBe("inv-0123456789ab");
    });

    it("treats a message without the prefix as normal text", () => {
        expect(parseGameInvite("inv-0123456789ab")).toBeNull();
        expect(parseGameInvite("let's play /invite later")).toBeNull();
    });

    it("treats an invite with an invalid room id as normal text", () => {
        expect(parseGameInvite(`${GAME_INVITE_PREFIX}hi there`)).toBeNull();
        expect(parseGameInvite(`${GAME_INVITE_PREFIX}../lobby`)).toBeNull();
        expect(parseGameInvite(`${GAME_INVITE_PREFIX}${"a".repeat(21)}`)).toBeNull();
    });

    it("treats the prefix alone as normal text", () => {
        expect(parseGameInvite(GAME_INVITE_PREFIX)).toBeNull();
        expect(parseGameInvite("/invite")).toBeNull();
    });
});
