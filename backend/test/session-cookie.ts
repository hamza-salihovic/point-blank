import type request from "supertest";
import { AUTH_COOKIE } from "../src/auth/auth-cookie";

// The raw Set-Cookie line for the session cookie
export function sessionCookie(res: request.Response): string {
  const header = res.headers["set-cookie"] as string | string[] | undefined;
  const cookies = Array.isArray(header) ? header : header ? [header] : [];
  const cookie = cookies.find((c) => c.startsWith(`${AUTH_COOKIE}=`));
  if (!cookie) {
    throw new Error(`Response did not set ${AUTH_COOKIE}`);
  }
  return cookie;
}

// "name=value" to send back, as a browser would
export function cookieHeader(res: request.Response): string {
  return sessionCookie(res).split(";")[0];
}
