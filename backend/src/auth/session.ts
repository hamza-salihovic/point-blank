import type { JwtService } from "@nestjs/jwt";

// The user id in a valid session token; null when the token is missing, forged or expired.
// Shared by JwtAuthGuard, AuthService.sessionUser and the SocketAuth handshake.
export async function userIdFromToken(
  jwt: JwtService,
  token: unknown,
): Promise<string | null> {
  if (typeof token !== "string") {
    return null;
  }

  try {
    const payload = await jwt.verifyAsync<{ sub: string }>(token);
    return payload.sub;
  } catch {
    return null;
  }
}
