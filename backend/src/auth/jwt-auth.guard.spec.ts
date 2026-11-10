import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it } from "vitest";
import { AUTH_COOKIE } from "./auth-cookie";
import { JwtAuthGuard } from "./jwt-auth.guard";

const SECRET = "unit-test-secret";
const USER_ID = "8f0c2a4e-3c1b-4d6a-9e7f-1a2b3c4d5e6f";

const jwt = new JwtService({ secret: SECRET });
const guard = new JwtAuthGuard(jwt);

type FakeRequest = { cookies?: Record<string, unknown>; userId?: string };

function contextFor(req: FakeRequest): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

describe("JwtAuthGuard", () => {
  it("lets a valid session cookie through and puts the user id on the request", async () => {
    const token = await jwt.signAsync({ sub: USER_ID });
    const req: FakeRequest = { cookies: { [AUTH_COOKIE]: token } };

    await expect(guard.canActivate(contextFor(req))).resolves.toBe(true);
    expect(req.userId).toBe(USER_ID);
  });

  it("refuses a request without cookies", async () => {
    await expect(guard.canActivate(contextFor({}))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("refuses a request without the session cookie", async () => {
    const req: FakeRequest = { cookies: { other: "value" } };

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("refuses a token signed with another secret", async () => {
    const forged = await new JwtService({ secret: "attacker" }).signAsync({
      sub: USER_ID,
    });
    const req: FakeRequest = { cookies: { [AUTH_COOKIE]: forged } };

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(req.userId).toBeUndefined();
  });

  it("refuses an expired token", async () => {
    const expired = await jwt.signAsync({
      sub: USER_ID,
      exp: Math.floor(Date.now() / 1000) - 60,
    });
    const req: FakeRequest = { cookies: { [AUTH_COOKIE]: expired } };

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('refuses an unsigned "alg: none" token', async () => {
    const unsigned = `${base64url({ alg: "none", typ: "JWT" })}.${base64url({ sub: USER_ID })}.`;
    const req: FakeRequest = { cookies: { [AUTH_COOKIE]: unsigned } };

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it("refuses a token whose payload was edited after signing", async () => {
    const [header, , signature] = (await jwt.signAsync({ sub: USER_ID })).split(".");
    const tampered = `${header}.${base64url({ sub: "someone-else" })}.${signature}`;
    const req: FakeRequest = { cookies: { [AUTH_COOKIE]: tampered } };

    await expect(guard.canActivate(contextFor(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
