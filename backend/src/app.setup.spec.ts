import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { configureApp } from "./app.setup";

// The CORS middleware answers preflight requests before any controller runs.
async function preflight(host: string | undefined, origin: string, port?: string): Promise<request.Response> {
  vi.stubEnv("PUBLIC_HOST", host);
  vi.stubEnv("HTTPS_PORT", port);
  vi.stubEnv("WEB_ORIGIN", "https://stale.test");
  const moduleRef = await Test.createTestingModule({}).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  try {
    configureApp(app);
    await app.init();
    return await request(app.getHttpServer())
      .options("/api/auth/login")
      .set("Origin", origin)
      .set("Access-Control-Request-Method", "POST");
  } finally {
    await app.close();
  }
}

describe("login preflight", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[host: string | undefined, origin: string, port?: string]>([
    [undefined, "https://localhost"],
    ["", "https://localhost"],
    ["localhost", "https://localhost"],
    ["bad host", "https://localhost"],
    ["fe80::1%eno1", "https://localhost:8443", "8443"],
    ["demo.test", "https://localhost"],
    ["demo.test", "https://demo.test"],
    ["DeMo.TeSt", "https://demo.test"],
    ["192.0.2.10", "https://192.0.2.10"],
    ["fd00::42", "https://[fd00::42]"],
    ["FD00:0:0:0:0:0:0:42", "https://[fd00::42]"],
    ["demo.test", "https://localhost:8443", "8443"],
    ["demo.test", "https://demo.test:8443", "8443"],
    ["192.0.2.10", "https://192.0.2.10:9443", "9443"],
    ["FD00:0:0:0:0:0:0:42", "https://[fd00::42]:8443", "8443"],
    ["demo.test", "https://demo.test", "443"],
  ])("PUBLIC_HOST=%s allows credentials from %s", async (host, origin, port) => {
    const res = await preflight(host, origin, port);
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-origin"]).toBe(origin);
    expect(res.headers["access-control-allow-credentials"]).toBe("true");
  });

  it.each<[origin: string, port?: string]>([
    ["http://demo.test"],
    ["https://demo.test:8443"],
    ["https://demo.test.evil.test"],
    ["https://stale.test"],
    ["https://localhost", "8443"],
    ["https://demo.test", "8443"],
    ["https://demo.test:9443", "8443"],
  ])("omits CORS permission for %s", async (origin, port) => {
    const res = await preflight("demo.test", origin, port);
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
