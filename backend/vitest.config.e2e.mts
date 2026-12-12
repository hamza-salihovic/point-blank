import { resolve } from "node:path";
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";
import { testDatabaseUrl } from "./test/test-database.mts";

// E2E tests: test/**/*.e2e-spec.ts boot the real Nest app against a real Postgres.
// They use their own database (<name>_test), which global-setup creates and migrates.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  resolve: {
    // The shared package's source, like the frontend's Vite alias: tests always see this
    // branch's contracts, not a shared/dist built earlier (dist is gitignored, so it goes
    // stale when you switch branches)
    alias: {
      "@pointblank/shared": resolve(import.meta.dirname, "../shared/src/index.ts"),
    },
  },
  test: {
    include: ["test/**/*.e2e-spec.ts"],
    globalSetup: ["test/global-setup.ts"],
    env: {
      DATABASE_URL: testDatabaseUrl(),
      JWT_SECRET: "e2e-test-secret",
      NODE_ENV: "test",
    },
    // All files share one database and wipe it between tests
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
