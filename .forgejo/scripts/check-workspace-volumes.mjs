// Fails when package-lock.json nests packages under a workspace folder that the dev containers
// don't share through one named volume. npm puts a package into <workspace>/node_modules when
// its version conflicts with the hoisted one. The backend installs every workspace
// (docker-install-deps.sh): without a volume there, npm ci writes into the host folder through
// the .:/app bind mount, and a service that mounts a different volume finds it empty.
//
// Usage: docker compose config --format json | node .forgejo/scripts/check-workspace-volumes.mjs
import { readFileSync } from "node:fs";

// The service whose entrypoint runs docker-install-deps.sh
const installer = "backend";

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
  // loaded by every dev service. The installer writes the packages, so it needs the volume too.
  const runsIn = devServices.some(([name]) => name === workspace) ? [workspace] : devServices.map(([name]) => name);
  const target = `/app/${workspace}/node_modules`;
  const sources = new Set();
  for (const [name, service] of devServices.filter(([name]) => name === installer || runsIn.includes(name))) {
    const volume = service.volumes.find((volume) => volume.type === "volume" && volume.target === target);
    if (volume) {
      sources.add(volume.source);
      console.log(`ok: ${name} has a volume at ${target} (${nested.join(", ")})`);
    } else {
      missing.push(`service "${name}" has no named volume at ${target}, but package-lock.json nests ${nested.join(", ")} there`);
    }
  }
  if (sources.size > 1) {
    missing.push(`services mount different volumes at ${target} (${[...sources].join(", ")}); they must share the one ${installer} installs into`);
  }
}

if (missing.length > 0) {
  console.error(missing.join("\n"));
  console.error("Add the volume in docker-compose.yml and to the clean target in the Makefile.");
  process.exit(1);
}
