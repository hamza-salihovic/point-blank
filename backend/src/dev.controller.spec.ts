import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { listen } from "../test/socket-client";
import { DevController } from "./dev.controller";
import { PrismaService } from "./prisma/prisma.service";

// Real HTTP server with main.ts's prefix, so the path below is the URL the README links to
let app: INestApplication;
let url: string;

beforeEach(async () => {
  const moduleRef = await Test.createTestingModule({
    controllers: [DevController],
    providers: [{ provide: PrismaService, useValue: {} }],
  }).compile();
  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("api");
  url = await listen(app);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await app.close();
});

describe("GET /api/dev/socket-test", () => {
  it("serves the manual test page as HTML", async () => {
    const response = await fetch(`${url}/api/dev/socket-test`);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("lobby:create_room");
  });

  it("is not found in production", async () => {
    vi.stubEnv("NODE_ENV", "production");

    const response = await fetch(`${url}/api/dev/socket-test`);

    expect(response.status).toBe(404);
  });
});
