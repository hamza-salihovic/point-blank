import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { Client } from "pg";
import { databaseName, testDatabaseUrl } from "./test-database.mts";

// Runs once before the e2e files: create the test database if needed and apply all migrations,
// so the tests run against exactly the schema `prisma migrate deploy` gives production.
export default async function setup(): Promise<void> {
  const url = new URL(testDatabaseUrl());
  const name = databaseName(url);

  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (error) {
    // Otherwise Vitest only reports "No test files found" next to a bare ECONNREFUSED
    throw new Error(
      `E2E tests need Postgres at ${url.host} (from TEST_DATABASE_URL or DATABASE_URL): ${String(error)}`,
      { cause: error },
    );
  }
  try {
    const existing = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [name],
    );
    if (existing.rowCount === 0) {
      await client.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
    }
  } finally {
    await client.end();
  }

  try {
    execFileSync("npx", ["prisma", "migrate", "deploy"], {
      cwd: resolve(__dirname, ".."),
      env: { ...process.env, DATABASE_URL: url.toString() },
      stdio: "pipe",
    });
  } catch (error) {
    const output = error as { stdout?: Buffer; stderr?: Buffer };
    throw new Error(
      `prisma migrate deploy failed on the test database:\n${output.stdout?.toString() ?? ""}${output.stderr?.toString() ?? ""}`,
      { cause: error },
    );
  }
}
