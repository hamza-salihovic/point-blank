import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import type { INestApplication } from "@nestjs/common";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import { createTestApp, resetDatabase } from "./app";

let app: INestApplication;
let prisma: PrismaService;

function seed(password: string) {
  execFileSync(process.execPath, ["--import", "tsx", "prisma/seed.ts"], {
    cwd: resolve(__dirname, ".."),
    env: { ...process.env, SEED_USER_PASSWORD: password },
  });
}

beforeAll(async () => {
  app = await createTestApp();
  prisma = app.get(PrismaService);
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  await resetDatabase(app);
  seed("first demo password");
});

it("keeps a renamed demo account and rotates its password on restart", async () => {
  const demo = await prisma.user.update({
    where: { username: "hasaliho" },
    data: { username: "renamed" },
  });

  seed("next demo password");

  const user = await prisma.user.findUniqueOrThrow({ where: { id: demo.id } });
  expect(user.username).toBe("renamed");
  expect(user.email).toBe(demo.email);
  expect(await bcrypt.compare("next demo password", user.passwordHash ?? "")).toBe(true);
  expect(await prisma.user.count()).toBe(5);
});

it("leaves a player who took the demo account's old username and email alone", async () => {
  const demo = await prisma.user.update({
    where: { username: "hasaliho" },
    data: { username: "renamed", email: "edited@example.com" },
  });
  const player = await prisma.user.create({
    data: {
      username: "hasaliho",
      email: "hasaliho@pointblank.local",
      passwordHash: await bcrypt.hash("personal password", 4),
    },
  });

  seed("next demo password");

  expect(await prisma.user.findUnique({ where: { id: player.id } })).toEqual(player);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: demo.id } });
  expect(await bcrypt.compare("next demo password", user.passwordHash ?? "")).toBe(true);
});
