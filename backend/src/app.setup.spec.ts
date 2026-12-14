import { Test } from "@nestjs/testing";
import request from "supertest";
import { afterEach, describe, it, vi } from "vitest";
import { configureApp } from "./app.setup";

describe("configureApp CORS", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[string | undefined, string, string]>([
    [undefined, "8443", "https://localhost:8443"],
    ["https://localhost", "9443", "https://localhost:9443"],
    ["https://localhost:8443", "443", "https://localhost"],
    ["http://localhost:5173", "8443", "http://localhost:5173"],
    ["https://dev.example.org:9443", "443", "https://dev.example.org:9443"],
  ])("CORS with WEB_ORIGIN=%s and HTTPS_PORT=%s allows %s", async (origin, port, expected) => {
    vi.stubEnv("WEB_ORIGIN", origin);
    vi.stubEnv("HTTPS_PORT", port);
    const moduleRef = await Test.createTestingModule({}).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    try {
      configureApp(app);
      await app.init();
      await request(app.getHttpServer())
        .options("/api/health")
        .set("Origin", expected)
        .expect("Access-Control-Allow-Origin", expected);
    } finally {
      await app.close();
    }
  });
});
