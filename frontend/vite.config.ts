import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const frontendRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@pointblank/shared": resolve(frontendRoot, "../shared/src/index.ts"),
    },
  },
  optimizeDeps: {
    include: [
      "three",
      "three/addons/controls/OrbitControls.js",
      "three/addons/loaders/GLTFLoader.js",
      "@dimforge/rapier3d-compat",
      "lil-gui",
    ],
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    fs: {
      allow: [frontendRoot, resolve(frontendRoot, "..")],
    },
    // Leave the WebSocket URL to the browser so live reload follows Caddy's public URL.
    hmr: true,
    watch: {
      usePolling: true,
      interval: 300,
    },
  },
});
