import type { CookieOptions } from "express";

export const AUTH_COOKIE = "access_token";

// Keep in sync with signOptions.expiresIn in session.module.ts
export const AUTH_TTL_SECONDS = 60 * 60 * 24;

// HttpOnly: page scripts can't read the token. Same origin via Caddy, so the
// Socket.IO handshake sends it too.
export const authCookieOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: "/",
};

export const FLOW_COOKIE = "__Host-42-flow";

export function setAuthCookie(res: import("express").Response, token: string) {
  res.cookie(AUTH_COOKIE, token, {
    ...authCookieOptions,
    maxAge: AUTH_TTL_SECONDS * 1000,
  });
}
