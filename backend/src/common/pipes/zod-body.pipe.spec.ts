import { BadRequestException } from "@nestjs/common";
import { registerSchema } from "@pointblank/shared";
import { describe, expect, it } from "vitest";
import { ZodBodyPipe } from "./zod-body.pipe";

describe("ZodBodyPipe", () => {
  const pipe = new ZodBodyPipe(registerSchema);

  it("returns the parsed body, with the schema's transforms applied", () => {
    const body = pipe.transform({
      username: "  Point_Blank ",
      email: " Player@Example.COM ",
      password: " keep my spaces ",
    });

    expect(body).toEqual({
      username: "point_blank",
      email: "player@example.com",
      password: " keep my spaces ",
    });
  });

  it("drops keys the schema does not know", () => {
    const body = pipe.transform({
      username: "player",
      email: "player@example.com",
      password: "password123",
      wins: 9000,
    });

    expect(body).not.toHaveProperty("wins");
  });

  it("throws a 400 listing every failing field", () => {
    let caught: unknown;
    try {
      pipe.transform({ username: "a", email: "not-an-email", password: "short" });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(BadRequestException);
    const response = (caught as BadRequestException).getResponse() as {
      message: string;
      issues: { path: (string | number)[] }[];
    };
    expect(response.message).toBe("Validation failed");
    expect(response.issues.map((issue) => issue.path[0])).toEqual([
      "username",
      "email",
      "password",
    ]);
  });

  it("rejects a missing body", () => {
    expect(() => pipe.transform(undefined)).toThrow(BadRequestException);
  });
});
