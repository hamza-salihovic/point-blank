import { WsException } from "@nestjs/websockets";
import { lobbyRoomSchema } from "@pointblank/shared";
import { describe, expect, it } from "vitest";
import { ZodValidationPipe } from "./zod-validation.pipe";

describe("ZodValidationPipe", () => {
  const pipe = new ZodValidationPipe(lobbyRoomSchema);

  it("returns the parsed payload, with the schema's transforms applied", () => {
    expect(pipe.transform({ roomId: "  room-1  " })).toEqual({ roomId: "room-1" });
  });

  it("drops keys the schema does not know", () => {
    expect(pipe.transform({ roomId: "room-1", admin: true })).toEqual({
      roomId: "room-1",
    });
  });

  it("throws a WsException carrying the Zod issues", () => {
    let caught: unknown;
    try {
      pipe.transform({ roomId: "" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(WsException);
    const body = (caught as WsException).getError() as {
      message: string;
      issues: { path: (string | number)[] }[];
    };
    expect(body.message).toBe("Validation failed");
    expect(body.issues).toHaveLength(1);
    expect(body.issues[0].path).toEqual(["roomId"]);
  });

  it.each([undefined, null, "room-1", 42, []])("rejects a non-object payload (%j)", (payload) => {
    expect(() => pipe.transform(payload)).toThrow(WsException);
  });
});
