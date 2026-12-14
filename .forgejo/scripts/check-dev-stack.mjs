// Checks the dev stack's Make and Compose wiring: .env bootstrap, rootless detection, ports,
// restart labels, the npm volume repair and make test's isolation. It runs Make against the real
// Compose parser without starting containers or needing a school PC.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "pointblank-"));
try {
  for (const file of ["Makefile", "docker-compose.yml", "docker-dev.sh", ".env.example", "package-lock.json"]) {
    copyFileSync(file, join(dir, file));
  }
  const backendInputs = [
    "shared/src/index.ts", "shared/package.json", "shared/tsconfig.json",
    "backend/prisma/schema.prisma", "backend/prisma/migrations/001/migration.sql",
    "backend/prisma/seed.ts", "backend/prisma.config.ts",
  ];
  mkdirSync(join(dir, "shared/src/nested"), { recursive: true });
  mkdirSync(join(dir, "backend/prisma/migrations/001"), { recursive: true });
  for (const file of backendInputs) writeFileSync(join(dir, file), "original");
  const prepare = () => execFileSync("make", ["prepare"], { cwd: dir });
  prepare();
  const created = readFileSync(join(dir, ".env"), "utf8");
  assert.equal(statSync(join(dir, ".env")).mode & 0o077, 0);
  assert.match(created, /^JWT_SECRET=[a-f0-9]{64}$/m);
  assert.match(created, /^POSTGRES_DB=pointblank$/m);
  prepare();
  assert.equal(readFileSync(join(dir, ".env"), "utf8"), created);

  // A CI runner may itself be root. Simulate nonzero IDs distinct from the stale .env.
  writeFileSync(join(dir, "id"), `#!/bin/sh
case "$1" in
  -u) echo 4242 ;;
  -g) echo 4243 ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  // Render the real Compose configuration at the point Make would build the dev image.
  writeFileSync(join(dir, "docker"), `#!/bin/sh
case "$1 $2" in
  "info "*) echo "$SECURITY_OPTIONS"; exit 0 ;;
  "compose build") touch built; exit 0 ;;
  "compose up")
    test "$COMPOSE_ANSI" = never || { echo "Expected line-by-line Compose output" >&2; exit 1; }
    case " $* " in *" --build "*) ;; *) exit 1 ;; esac ;;
  "compose run")
    test -f built || exit 1
    printf '%s\\n' "$@" > test-args ;;
  "compose port") echo "127.0.0.1:$PUBLISHED_PORT"; exit 0 ;;
  *) exit 1 ;;
esac
PATH="$ORIGINAL_PATH" docker compose config --format json > config.json
`, { mode: 0o755 });
  writeFileSync(join(dir, "curl"), '#!/bin/sh\nfor url do :; done\necho "$url" >> probe\n', { mode: 0o755 });

  const original = readFileSync(".env.example", "utf8") + "\nHOST_UID=102274\nHOST_GID=4224\n";
  const env = {
    HOME: process.env.HOME,
    PATH: dir + ":" + process.env.PATH,
    ORIGINAL_PATH: process.env.PATH,
  };
  function check(target, rootless, http, https, overrides = "") {
    writeFileSync(join(dir, ".env"), original + overrides);
    writeFileSync(join(dir, "probe"), "");
    const stdout = execFileSync("make", [target], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...env,
        SECURITY_OPTIONS: rootless ? '["name=seccomp,profile=builtin","name=rootless"]' : '["name=seccomp,profile=builtin"]',
        PUBLISHED_PORT: https,
      },
    });
    const services = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).services;
    const { backend, frontend, db, proxy, permissions } = services;
    // Docker Engine < 25 and Compose < 2.20.2 reject start_interval
    for (const service of [backend, frontend, db]) {
      assert.equal(service.healthcheck.start_interval, undefined);
    }
    assert.equal(backend.depends_on.permissions.condition, "service_completed_successfully");
    assert.equal(permissions.user, "0:0");
    // The ownership fix must cover every named volume the backend writes to, and never reach
    // source files, certificates or Postgres. Its loop walks /volumes/*, one folder per volume.
    const named = (s) => s.volumes.filter((v) => v.type === "volume").map((v) => v.source).sort();
    assert.deepEqual(named(permissions), named(backend));
    assert.ok(permissions.volumes.every((v) => v.type === "volume" && v.target === "/volumes/" + v.source));
    assert.equal(backend.build.args.HOST_UID, rootless ? "0" : "4242");
    assert.equal(backend.build.args.HOST_GID, rootless ? "0" : "4243");
    assert.equal(proxy.ports.find((p) => p.target === 80).published, http);
    assert.equal(proxy.ports.find((p) => p.target === 443).published, https);
    assert.equal(proxy.environment.HTTPS_PORT, https);
    assert.equal(backend.environment.HTTPS_PORT, https);
    if (target === "up") {
      const url = https === "443" ? "https://localhost" : "https://localhost:" + https;
      assert.deepEqual(readFileSync(join(dir, "probe"), "utf8").trim().split("\n"), [url + "/api/health", url]);
      assert.ok(stdout.endsWith(`\nReady at ${url}\n`));
    }
    assert.equal(readFileSync(join(dir, ".env"), "utf8"), original + overrides);
    return services;
  }

  const before = check("up", true, "8080", "8443");
  writeFileSync(join(dir, "package-lock.json"), "{}\n");
  const after = check("up", true, "8080", "8443");
  for (const name of ["backend", "frontend"]) {
    assert.notDeepEqual(before[name].labels, after[name].labels, name + " must restart after a lockfile change");
  }

  // Only backend runs the shared build and Prisma commands. Ignore timestamps and build output.
  utimesSync(join(dir, "shared/src/index.ts"), 1, 1);
  mkdirSync(join(dir, "shared/dist"));
  writeFileSync(join(dir, "shared/dist/index.js"), "generated");
  const unchanged = check("up", true, "8080", "8443");
  for (const name of ["backend", "frontend"]) assert.deepEqual(unchanged[name].labels, after[name].labels);

  let previous = unchanged.backend.labels;
  function checkBackendChange(change) {
    const { backend, frontend } = check("up", true, "8080", "8443");
    assert.notDeepEqual(backend.labels, previous, change + " must restart backend");
    assert.deepEqual(frontend.labels, unchanged.frontend.labels, change + " must keep frontend running");
    previous = backend.labels;
  }
  for (const file of backendInputs) {
    writeFileSync(join(dir, file), "modified");
    checkBackendChange(file);
  }
  const originalLabels = previous;
  const added = join(dir, "shared/src/nested/new file.ts");
  const renamed = join(dir, "shared/src/nested/renamed.ts");
  writeFileSync(added, "new");
  checkBackendChange("Adding shared source");
  renameSync(added, renamed);
  checkBackendChange("Renaming shared source");
  rmSync(renamed);
  checkBackendChange("Removing shared source");
  assert.deepEqual(previous, originalLabels);

  check("up", false, "80", "443");
  check("up", true, "8080", "9443", "HTTPS_PORT=9443\n");
  check("up", false, "9080", "9443", "HTTP_PORT=9080\nHTTPS_PORT=9443\n");
  const { backend } = check("test", true, "8080", "8443");
  // The test process must never install into a live dependency volume or write
  // a new Prisma client into the directory watched by Nest.
  const args = readFileSync(join(dir, "test-args"), "utf8").split("\n");
  const options = args.slice(2, args.indexOf("backend"));
  assert.ok(options.includes("--rm"));
  const privateVolumes = options.filter((_, i) => options[i - 1] === "-v");
  for (const { target } of backend.volumes.filter((v) => v.target.endsWith("/node_modules"))) {
    assert.ok(privateVolumes.includes(target), `Tests need their own ${target}`);
  }
  assert.ok(privateVolumes.includes("/app/backend/src/generated"));
  // make prepare creates each mount point inside the bind mount, or the daemon would create it as root
  for (const target of privateVolumes.filter((t) => t.startsWith("/app/"))) {
    assert.ok(existsSync(join(dir, target.slice("/app/".length))), "make prepare must create " + target);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
