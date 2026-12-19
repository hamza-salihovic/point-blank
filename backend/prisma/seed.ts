import { config } from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";
import { BCRYPT_ROUNDS } from "../src/auth/auth.service"

config({ path: resolve(process.cwd(), "../.env") });

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set`);
  }
  return value;
}

const connectionString = requiredEnv("DATABASE_URL");
const seedPassword = requiredEnv("SEED_USER_PASSWORD");

const LOGINS = ["hasaliho", "vpoka", "johuber", "kmashkoo", "kmautner"];

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main(): Promise<void> {
  const hashes: string[] = [];
  for (let i = 0; i < LOGINS.length; i++) {
	hashes.push(await bcrypt.hash(seedPassword, BCRYPT_ROUNDS));
  }

  const transactions = [];
  for (let i = 0; i < LOGINS.length; i++) {
	transactions.push(prisma.user.updateMany({
      where: { seedLogin: LOGINS[i] },
      data: { passwordHash: hashes[i] },
    }));
  }
  transactions.push(prisma.user.createMany({
      data: LOGINS.map((login, index) => ({
        seedLogin: login,
        username: login,
        email: `${login}@pointblank.local`,
        passwordHash: hashes[index]
      })),
      skipDuplicates: true,
    }));
  await prisma.$transaction(transactions);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    await prisma.$disconnect();
    throw error;
  });
