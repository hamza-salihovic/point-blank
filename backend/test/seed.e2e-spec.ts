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

it("Seeded users have different password hashes but identical passwords", async () => {
	let dbHashes: string[] = [];

	const firstQuery = await prisma.user.findMany({
		where: {seedLogin: {not: null}}
	});
	for (const user of firstQuery) {
		if (user.passwordHash == null) {
			throw new Error("(First seed) Illegal null password hash in testing DB!");
		}
		dbHashes.push(user.passwordHash);
	}
	expect(new Set(dbHashes).size, "(First seed) Require 5 password hashes from the 5 seeded accounts").toEqual(5);

	//verify that hashes are unique
	for (let i = 0; i < dbHashes.length - 1; i++) {
		for (let j = i + 1; j < dbHashes.length; j++) {
			expect(dbHashes[i], "(First seed) Found identical hash in seeded database!").not.toEqual(dbHashes[j]);
		}
	}

	//second seed
	dbHashes = [];
	const seedPwd: string = "password";
	seed(seedPwd);

	//gather password hashes
	const secondQuery = await prisma.user.findMany({
		where: {seedLogin: {not: null}}
	});
	for (const user of secondQuery) {
		if (user.passwordHash == null) {
			throw new Error("(Second seed) Illegal null password hash in testing DB!");
		}
		dbHashes.push(user.passwordHash);
	}
	expect(new Set(dbHashes).size, "(Second seed) Require 5 password hashes from the 5 seeded accounts").toEqual(5);

	//verify that hashes are unique
	for (let i = 0; i < dbHashes.length - 1; i++) {
		for (let j = i + 1; j < dbHashes.length; j++) {
			expect(dbHashes[i], "(Second seed) Found identical hash in seeded database!").not.toEqual(dbHashes[j]);
		}
	}

	//verify that real passwords are the same
	for (const hash of dbHashes) {
		expect(await bcrypt.compare(seedPwd, hash), "(Second seed) Found password mismatch in seeded database!").toBe(true);
	}
});