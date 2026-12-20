#!/bin/sh
# Only an explicit check requests an application token. Startup stays offline.
set -eu
if ! sh "$(dirname "$0")/docker-dev.sh" dev exec -T backend node - "${1:-}" <<'NODE'
const fs = require("node:fs");
async function check() {
  const origin = process.env.FORTY_TWO_ORIGIN;
  if (!process.env.FORTY_TWO_CLIENT_ID || !origin)
    throw new Error("Check the three optional 42 settings in .env and run make dev.");
  const url = URL.parse(origin);
  if (url?.protocol !== "https:" || url.origin !== origin)
    throw new Error("Invalid site origin. Set FORTY_TWO_ORIGIN in .env to the HTTPS address shown by make dev.");
  let secret;
  try {
    secret = fs.readFileSync("/run/secrets/forty_two_secret", "utf8").trim();
  } catch {
    throw new Error("Check FORTY_TWO_SECRET_FILE in .env and the file permissions.");
  }
  if (!secret) throw new Error("Check FORTY_TWO_SECRET_FILE in .env and make sure the file contains the application secret.");
  const response = await fetch("http://127.0.0.1:3000/api/auth/42/status", {
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || (await response.json()).origin !== origin)
    throw new Error("The backend has not loaded the settings. Run make down, then make dev.");
  if (process.argv[2] === "--live") {
    let token;
    try {
      token = await fetch("https://api.intra.42.fr/oauth/token", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(10000),
        body: new URLSearchParams({
          grant_type: "client_credentials",
          client_id: process.env.FORTY_TWO_CLIENT_ID,
          client_secret: secret,
        }),
      });
    } catch {
      throw new Error("Could not reach 42 securely. Try again later.");
    }
    const result = await token.json().catch(() => null);
    if (result?.error === "invalid_client")
      throw new Error("42 rejected the credentials. Check the application UID and secret.");
    if (!token.ok || typeof result?.access_token !== "string" || !result.access_token)
      throw new Error("42 could not confirm application credentials (HTTP " + token.status + ").");
    console.log("42 accepted the application UID and secret.");
  }
  console.log("42 settings loaded. Open " + origin + "/login to test authorization.");
  console.log("Registered redirect URI must match " + origin + "/api/auth/42/callback");
}
check().catch(error => {
  console.error("42 setup: " + error.message);
  process.exitCode = 1;
});
NODE
then
  echo "Run this check on the machine running the app, after make dev." >&2
  exit 1
fi
