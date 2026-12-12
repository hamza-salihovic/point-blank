import { resolve } from "node:path";
import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// Unit tests: src/**/*.spec.ts, no database needed.
// SWC instead of esbuild because Nest's DI needs emitDecoratorMetadata.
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
    include: ["src/**/*.spec.ts"],
    env: {
      JWT_SECRET: "unit-test-secret",
    },
  },
});
