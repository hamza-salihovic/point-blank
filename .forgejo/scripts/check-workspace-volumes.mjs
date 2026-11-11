// Fails when package-lock.json nests packages under a workspace folder that a dev container
// can't see. npm puts a package into <workspace>/node_modules when its version conflicts with
// the hoisted one. The image has that folder, but the .:/app bind mount hides it, so the
// service needs a named volume there (Docker fills a new volume from the image).
//
// Usage: docker compose config --format json | node .forgejo/scripts/check-workspace-volumes.mjs
import { readFileSync } from "node:fs";

const compose = JSON.parse(readFileSync(0, "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const { workspaces } = JSON.parse(readFileSync("package.json", "utf8"));

// Services that get the repository through a bind mount over /app
const devServices = Object.entries(compose.services).filter(([, service]) =>
  (service.volumes ?? []).some((volume) => volume.type === "bind" && volume.target === "/app"),
);

const missing = [];
for (const workspace of workspaces) {
  const prefix = `${workspace}/node_modules/`;
  const nested = Object.keys(lock.packages)
    .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes("/node_modules/"))
    .map((path) => path.slice(prefix.length));
  if (nested.length === 0) continue;

  // A workspace with a service of the same name only runs there; any other one (shared) is
  // loaded by every dev service.
  const ownService = devServices.filter(([name]) => name === workspace);
  const target = `/app/${workspace}/node_modules`;
  for (const [name, service] of ownService.length > 0 ? ownService : devServices) {
    const mounted = service.volumes.some((volume) => volume.type === "volume" && volume.target === target);
    if (mounted) {
      console.log(`ok: ${name} has a volume at ${target} (${nested.join(", ")})`);
    } else {
      missing.push(`service "${name}" has no named volume at ${target}, but package-lock.json nests ${nested.join(", ")} there`);
    }
  }
}

if (missing.length > 0) {
  console.error(missing.join("\n"));
  console.error("Add the volume in docker-compose.yml and to the clean target in the Makefile.");
  process.exit(1);
}
