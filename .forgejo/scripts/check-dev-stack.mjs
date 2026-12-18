// Checks the dev stack's Make and Compose wiring: .env bootstrap, LAN and rootless detection, ports,
// restart labels, dependency installation and volume repair, and make test's isolation. It runs
// Make against the real Compose parser without starting containers or needing a school PC.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "pointblank-"));
try {
  for (const file of [
    "Makefile", "docker-compose.yml", "docker-dev.sh", "docker-install-deps.sh", ".env.example", "package-lock.json",
  ]) {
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
    if [ "$*" = "compose up -d --wait db" ]; then
      test -f repaired || exit 1
      touch db-ready
      exit 0
    fi
    # A global timeout would also cut short a slow first npm ci.
    case " $* " in *" --wait-timeout"*) exit 1 ;; esac
    case " $* " in *" --wait "*) ;; *) exit 1 ;; esac
    if [ "$FAIL" = up ]; then exit 1; fi
    test "$COMPOSE_ANSI" = never || { echo "Expected line-by-line Compose output" >&2; exit 1; }
    case " $* " in *" --build "*) ;; *) exit 1 ;; esac ;;
  "compose run")
    test -f built || exit 1
    if [ "$*" = "compose run --rm --no-deps permissions" ]; then touch repaired; exit 0; fi
    test -f db-ready || exit 1
    printf '%s\\n' "$@" > test-args ;;
  "compose port") echo "127.0.0.1:$PUBLISHED_PORT"; exit 0 ;;
  "compose exec")
    test -z "$PUBLIC_HOST" || { echo "Redundant PUBLIC_HOST lookup" >&2; exit 1; }
    test "$*" = "compose exec -T proxy printenv PUBLIC_HOST" || exit 1
    node -p 'require("./config.json").services.proxy.environment.PUBLIC_HOST'
    exit 0 ;;
  "compose logs") echo "$*"; exit 0 ;;
  *) exit 1 ;;
esac
PATH="$ORIGINAL_PATH" docker compose config --format json > config.json
`, { mode: 0o755 });
  // The failed probe exercises Make's retry loop without waiting two seconds per attempt.
  writeFileSync(join(dir, "sleep"), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(join(dir, "curl"), '#!/bin/sh\nfor url do :; done\necho "$url" >> probe\ntest "$FAIL" != curl\n', { mode: 0o755 });

  // Supply the host's route without relying on the CI runner's network.
  function stub(name, body) {
    writeFileSync(join(dir, name), "#!/bin/sh\n" + body + "\n", { mode: 0o755 });
  }
  stub("uname", 'echo "${TEST_OS:-Linux}"');
  stub("ip", 'test "$1 $2 $3" = "-4 route get" && echo "$4 via 10.11.0.1 dev eno1 src 10.11.5.42 uid 102274"');
  stub("route", 'test "$*" = "-n get default" && echo "  interface: en0"');
  stub("ipconfig", 'test "$*" = "getifaddr en0" && echo "192.168.1.42"');

  const original = readFileSync(".env.example", "utf8") + "\nHOST_UID=102274\nHOST_GID=4224\n";
  const env = {
    HOME: process.env.HOME,
    PATH: dir + ":" + process.env.PATH,
    ORIGINAL_PATH: process.env.PATH,
  };
  function check(target, {
    rootless = false,
    http = rootless ? "8080" : "80",
    https = rootless ? "8443" : "443",
    overrides = "",
    lanUrl = "",
    extraEnv = {},
  } = {}) {
    writeFileSync(join(dir, ".env"), original + overrides);
    writeFileSync(join(dir, "probe"), "");
    const stdout = execFileSync("make", [target], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...env,
        ...extraEnv,
        SECURITY_OPTIONS: rootless ? '["name=seccomp,profile=builtin","name=rootless"]' : '["name=seccomp,profile=builtin"]',
        PUBLISHED_PORT: https,
      },
    });
    const services = JSON.parse(readFileSync(join(dir, "config.json"), "utf8")).services;
    const { backend, frontend, db, proxy, permissions, install } = services;
    // Docker Engine < 25 and Compose < 2.20.2 reject start_interval
    for (const service of [backend, frontend, db, proxy]) {
      assert.equal(service.healthcheck.start_interval, undefined);
    }
    assert.equal(install.depends_on.permissions.condition, "service_completed_successfully");
    assert.deepEqual(install.command, ["sh", "docker-install-deps.sh"]);
    const source = backend.volumes.find((v) => v.type === "bind" && v.target === "/app").source;
    assert.ok(install.volumes.some((v) => v.type === "bind" && v.target === "/app" && v.source === source));
    // sh as PID 1 ignores SIGTERM, so a stop would wait 10 s for SIGKILL
    for (const name of ["backend", "frontend", "install"]) {
      assert.equal(services[name].init, true, name + " needs init: true");
      assert.equal(services[name].environment.TINI_KILL_PROCESS_GROUP, "1", name + " needs TINI_KILL_PROCESS_GROUP");
    }
    const seconds = (value) => Number(value.match(/^(\d+)s$/)[1]);
    for (const app of [backend, frontend]) {
      assert.equal(app.depends_on.install.condition, "service_completed_successfully");
      // Leave time for container startup even if every probe takes its full timeout.
      const { start_period, retries, interval, timeout } = app.healthcheck;
      assert.ok(seconds(start_period) + retries * (seconds(interval) + seconds(timeout)) <= 150);
    }
    assert.equal(permissions.user, "0:0");
    // The ownership fix must cover every named volume the backend writes to, and never reach
    // source files, certificates or Postgres. Its loop walks /volumes/*, one folder per volume.
    const named = (s) => s.volumes.filter((v) => v.type === "volume").map((v) => v.source).sort();
    assert.deepEqual(named(permissions), named(backend));
    for (const app of [backend, frontend]) {
      for (const mount of app.volumes.filter((v) => v.target.endsWith("/node_modules") || v.target === "/npm-cache")) {
        assert.ok(install.volumes.some((v) => v.target === mount.target && v.source === mount.source),
          "Installer must share " + mount.target);
      }
    }
    assert.ok(permissions.volumes.every((v) => v.type === "volume" && v.target === "/volumes/" + v.source));
    assert.equal(backend.build.args.HOST_UID, rootless ? "0" : "4242");
    assert.equal(backend.build.args.HOST_GID, rootless ? "0" : "4243");
    assert.equal(proxy.ports.find((p) => p.target === 80).published, http);
    assert.equal(proxy.ports.find((p) => p.target === 443).published, https);
    assert.equal(proxy.environment.HTTPS_PORT, https);
    assert.equal(backend.environment.HTTPS_PORT, https);
    assert.equal(backend.environment.PUBLIC_HOST, proxy.environment.PUBLIC_HOST);
    assert.equal(frontend.environment.PUBLIC_HOST, proxy.environment.PUBLIC_HOST);
    if (target === "up" || target === "lan") {
      const url = https === "443" ? "https://localhost" : "https://localhost:" + https;
      assert.deepEqual(readFileSync(join(dir, "probe"), "utf8").trim().split("\n"), [url + "/api/health", url]);
      const lan = lanUrl ? `LAN: ${lanUrl}\n` : "";
      assert.ok(stdout.endsWith(`\nReady at ${url}\n${lan}`), stdout);
    }
    assert.equal(readFileSync(join(dir, ".env"), "utf8"), original + overrides);
    return services;
  }

  const before = check("up", { rootless: true });
  // Exercise the actual one-shot command without a registry or Docker daemon.
  // Keep the installer's cache cleanup and temporary lockfile inside this fixture.
  stub("npm", 'echo "$*" >> npm-calls; test "$FAIL" != ci');
  const [command, ...installArgs] = before.install.command;
  function runInstall(fail = "") {
    return spawnSync(command, installArgs, {
      cwd: dir, env: { ...env, HOME: dir, TMPDIR: dir, FAIL: fail },
    }).status;
  }
  const npmCalls = () => readFileSync(join(dir, "npm-calls"), "utf8");
  assert.equal(runInstall(), 0);
  assert.equal(runInstall(), 0);
  assert.equal(npmCalls(), "ci\n", "A warm start must reuse installed packages");
  writeFileSync(join(dir, "package-lock.json"), "{}\n");
  const after = check("up", { rootless: true });
  for (const name of ["backend", "frontend", "install"]) {
    assert.notDeepEqual(before[name].labels, after[name].labels, name + " must restart after a lockfile change");
  }
  assert.equal(runInstall("ci"), 1, "A failed reinstall must stop startup");
  assert.equal(runInstall(), 0);
  assert.equal(runInstall(), 0);
  assert.equal(npmCalls(), "ci\nci\nci\n", "Retry a failed install, then reuse the new packages");

  // Only backend runs the shared build and Prisma commands. Ignore timestamps and build output.
  utimesSync(join(dir, "shared/src/index.ts"), 1, 1);
  mkdirSync(join(dir, "shared/dist"));
  writeFileSync(join(dir, "shared/dist/index.js"), "generated");
  const unchanged = check("up", { rootless: true });
  for (const name of ["backend", "frontend"]) assert.deepEqual(unchanged[name].labels, after[name].labels);

  let previous = unchanged.backend.labels;
  function checkBackendChange(change) {
    const { backend, frontend } = check("up", { rootless: true });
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

  check("up");
  check("up", { rootless: true, https: "9443", overrides: "HTTPS_PORT=9443\n" });
  check("up", { http: "9080", https: "9443", overrides: "HTTP_PORT=9080\nHTTPS_PORT=9443\n" });
  check("up", { overrides: "PUBLIC_HOST=demo.test\n", lanUrl: "https://demo.test" });
  check("up", { rootless: true, overrides: "PUBLIC_HOST=fd00::42\n", lanUrl: "https://[fd00::42]:8443" });
  check("up", {
    rootless: true, https: "9443", overrides: "HTTPS_PORT=9443\nPUBLIC_HOST=192.0.2.10\n",
    lanUrl: "https://192.0.2.10:9443",
  });

  check("lan", { rootless: true, lanUrl: "https://10.11.5.42:8443" });
  check("lan", {
    https: "9443", overrides: "PUBLIC_HOST=old.test\nHTTPS_PORT=9443\n",
    lanUrl: "https://192.168.1.42:9443", extraEnv: { TEST_OS: "Darwin" },
  });
  for (const route of ["exit 1", 'echo "local 1.1.1.1 dev lo src 127.0.0.1"']) {
    stub("ip", route);
    const offline = spawnSync("make", ["lan"], { cwd: dir, encoding: "utf8", env });
    assert.notEqual(offline.status, 0);
    assert.match(offline.stderr, /PUBLIC_HOST=.*make up/);
    assert.doesNotMatch(offline.stdout, /Ready at/);
  }
  // A manual host and ordinary localhost startup work even without a usable route.
  check("up", { lanUrl: "https://manual.test", extraEnv: { PUBLIC_HOST: "manual.test" } });
  check("up", { rootless: true });

  for (const FAIL of ["up", "curl"]) {
    const result = spawnSync("make", ["up"], {
      cwd: dir, encoding: "utf8", env: { ...env, FAIL, PUBLISHED_PORT: "9443" },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /^compose logs --tail=40 proxy backend install$/m);
    assert.doesNotMatch(result.stdout, /Ready at/);
  }
  const { backend } = check("test", { rootless: true });
  // The test process must never install into a live dependency volume or write
  // a new Prisma client into the directory watched by Nest.
  const args = readFileSync(join(dir, "test-args"), "utf8").split("\n");
  const options = args.slice(2, args.indexOf("backend"));
  assert.ok(options.includes("--rm"));
  assert.ok(options.includes("--no-deps"));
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
