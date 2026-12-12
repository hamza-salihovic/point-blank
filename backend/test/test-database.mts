import { config } from "dotenv";
import { resolve } from "node:path";

// Same repo-root .env the app and Prisma read
config({ path: resolve(import.meta.dirname, "../../.env"), quiet: true });

// TEST_DATABASE_URL if set, otherwise DATABASE_URL with "_test" appended to the
// database name, so `docker compose exec backend npm run test:e2e` never touches the dev data.
export function testDatabaseUrl(): string {
  const explicit = process.env.TEST_DATABASE_URL;
  const base = explicit ?? process.env.DATABASE_URL;
  if (!base) {
    throw new Error("Set TEST_DATABASE_URL or DATABASE_URL to run the e2e tests");
  }

  const url = new URL(base);
  if (!explicit) {
    url.pathname = `${url.pathname}_test`;
  }

  // The e2e suite empties every table, so refuse anything that is not clearly a test database
  const name = databaseName(url);
  if (!name.endsWith("_test")) {
    throw new Error(
      `Refusing to run e2e tests against "${name}": the database name must end in _test`,
    );
  }
  return url.toString();
}

export function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.slice(1));
}
