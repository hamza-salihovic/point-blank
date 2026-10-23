import { config } from "dotenv";
import { resolve } from "node:path";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";
import { PrismaClient } from "../src/generated/prisma/client";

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

const LOGINS = ["hasaliho", "vpoka", "johuber", "kmashkoo", "kmautner"] as const;

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main(): Promise<void> {
  const passwordHash = await bcrypt.hash(seedPassword, 12);

  for (const username of LOGINS) {
    await prisma.user.upsert({
      where: { username },
      update: { passwordHash },
      create: {
        username,
        email: `${username}@pointblank.local`,
        passwordHash,
      },
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error: unknown) => {
    await prisma.$disconnect();
    throw error;
  });
