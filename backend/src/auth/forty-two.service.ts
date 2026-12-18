import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { z } from "zod";

const api = "https://api.intra.42.fr";
export const FLOW_TTL = 10 * 60 * 1000;
const profile = z.object({
  id: z.number().int().positive().transform(String),
  login: z.string().max(100),
  email: z.string().nullish(),
});

type Flow =
  | { kind: "login" | "register"; state: string }
  | { kind: "link"; state: string; userId: string; session: string }
  | { kind: "pending"; formId: string; id: string; email: string; suggestion: string };

export function nonce() {
  return randomBytes(32).toString("base64url");
}

@Injectable()
export class FortyTwoService {
  readonly origin = process.env.FORTY_TWO_ORIGIN;
  private readonly clientId = process.env.FORTY_TWO_CLIENT_ID;
  private readonly callback = this.origin + "/api/auth/42/callback";
  private readonly secret = this.readSecret();
  private readonly flows = new Map<string, Flow>();

  private readSecret() {
    if (!this.origin || !this.clientId) return;
    const url = URL.parse(this.origin);
    if (url?.protocol !== "https:" || url.origin !== this.origin) return;
    try {
      return readFileSync("/run/secrets/forty_two_secret", "utf8").trim();
    } catch {
      return undefined;
    }
  }

  get enabled() {
    return !!this.secret;
  }

  // This app runs a single backend. A restart safely invalidates unfinished flows.
  save(flow: Flow) {
    if (this.flows.size >= 2000) throw new ServiceUnavailableException();
    const key = nonce();
    this.flows.set(key, flow);
    setTimeout(() => this.flows.delete(key), FLOW_TTL).unref();
    return key;
  }

  lookup(key: string) {
    return this.flows.get(key);
  }

  remove(key: string) {
    this.flows.delete(key);
  }

  authorizationUrl(state: string) {
    const params = new URLSearchParams({
      client_id: this.clientId!, redirect_uri: this.callback,
      response_type: "code", scope: "public", state,
    });
    return api + "/oauth/authorize?" + params.toString();
  }

  async identity(code: string) {
    if (!this.secret || !this.clientId) throw new ServiceUnavailableException();
    // Never forward credentials through a redirect, or log provider response bodies.
    const options = { redirect: "error", signal: AbortSignal.timeout(10000) } as const;
    const token = await fetch(api + "/oauth/token", {
      ...options, method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code", client_id: this.clientId,
        client_secret: this.secret, redirect_uri: this.callback, code,
      }),
    });
    if (!token.ok) throw new ServiceUnavailableException();
    const { access_token } = z.object({ access_token: z.string().min(1) }).parse(await token.json());
    const me = await fetch(api + "/v2/me", {
      ...options, headers: { Authorization: "Bearer " + access_token },
    });
    if (!me.ok) throw new ServiceUnavailableException();
    return profile.parse(await me.json());
  }
}
