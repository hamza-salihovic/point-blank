*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# Point Blank

**Point Blank** (`ft_transcendence`) is a two-player tabletop web game built around live and blank shotgun shells, inspired by *Buckshot Roulette*. With a dark, PS1-style low-poly 3D look, it combines a server-authoritative game engine with real-time multiplayer, CPU opponents, social features, statistics, and a key-authenticated public API.

[Description](#description) | [Instructions](#instructions) | [Team](#team-information) | [Project Management](#project-management) | [Tech Stack](#technical-stack) | [Database Schema](#database-schema) | [Features](#features-list) | [Modules](#modules) | [Contributions](#individual-contributions) | [Resources](#resources)

---

## Description

**Point Blank** is a self-hostable multiplayer web application and 3D tabletop game built for the 42 `ft_transcendence` curriculum.

Two players sit across from each other with a publicly known mix of **live** and **blank** shells loaded in a **hidden order**. Each player starts with **3 HP**. On your turn, you fire at **yourself** or your **opponent**, consuming the next shell in the magazine:

- **Blank at opponent:** no damage; the turn passes.
- **Blank at yourself:** no damage; **you keep the turn**.
- **Live shell:** the target loses 1 HP; the turn passes if both players are still alive.
- A **round** ends when a player reaches **0 HP**. Matches are **best-of-3** (first to 2 round wins).

Full game rules live in the [Forgejo Wiki: Point Blank Game Mechanics](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Point-Blank-Mechanics).

### Key Features

- **Core Tabletop Game Loop:** Server-authoritative 2-player matches with public shell counts, hidden shell order, 3 HP per round, and best-of-3 match progression.
- **Single-Player vs. AI:** Five CPU difficulty presets (`clueless`, `easy`, `normal`, `hard`, `gambler`) that act purely on public match state with human-like pacing.
- **Retro 3D Tabletop Scene:** Low-poly Three.js scene with custom models, Rapier 3D physics, PS1-style material shaders, audio, and an automatic 2D fallback when WebGL is unavailable.
- **Real-Time Multiplayer:** Authenticated 1v1 Socket.IO matches with lobby rooms, reconnection snapshots, turn clocks, and cumulative disconnect budgets.
- **Accounts, Social & Presence:** Password and optional 42 OAuth authentication, editable profiles, avatar uploads, friends list with blocking, persistent direct-message chat with game invites, and live user presence.
- **Statistics, Leaderboards & Achievements:** Separate single-player and multiplayer tracking, match history, leaderboards, and milestone achievements.
- **Public API:** Five API-key-authenticated operations with rate limiting and interactive Swagger documentation.
- **Accessible Legal Pages:** Built-in Privacy Policy and Terms of Service pages.

---

## Instructions

### Prerequisites

**Required to run the stack:**

- **Docker Engine** with the **Docker Compose v2** plugin supporting `docker compose up --wait` (both regular and rootless campus Docker are supported)
- **GNU Make** and standard POSIX shell utilities (`sh`, `awk`, `sed`)
- **Google Chrome** (latest stable version)

**Optional (for host tests or API demo):**

- **Node.js 22** (22.22.3+ recommended) and **Python 3 + Pillow** (`python3-pil` on Debian/Ubuntu, or `pillow` in an active venv), only if running backend E2E tests directly on the host instead of via `make test`
- **curl 7.82+**, **OpenSSL**, and **jq**, only for the optional Public API Bash demo script

> Container images bundle Node 22 Alpine, PostgreSQL 16 Alpine, and Caddy 2 Alpine, so no local Node or database installation is required for normal Docker usage.

### Quick Start (Local Development)

```bash
# 1. Clone the repository
git clone --branch dev https://git.42austria.org/hasaliho/ft_transcendence.git
cd ft_transcendence

# 2. Create .env interactively (or use: make setup AUTO=1)
make setup

# 3. Build and start the local development stack (same as: make dev)
make
```

Open the `Local:` URL printed by `make`. Caddy serves a self-signed local certificate (`tls internal`), so Chrome will show a certificate warning on the first visit. Check `/api/health` to verify the backend is up.

To stop the stack while keeping your database, avatars, certificates, and replay logs:

```bash
make down
```

### Ports & Docker Modes

`scripts/docker-dev.sh` detects whether Docker is running in regular or rootless mode on every run and selects matching container UID/GID mappings and default ports:

| Active Docker daemon | Container user (`UID:GID`) | Default HTTP port | Default HTTPS URL |
| --- | --- | --- | --- |
| Regular | Your host UID and GID | `80` | `https://localhost` |
| Rootless (42 campus) | `0:0` (maps to host account) | `8080` | `https://localhost:8443` |

To override ports, set `HTTP_PORT` or `HTTPS_PORT` in `.env` (choose ports above `1023` on campus machines) and rerun `make dev` or `make prod`. Only one mode runs at a time: `make dev` stops the production stack, and `make prod` stops the development stack. Both modes share the same persistent Docker volumes.

### Environment Setup (`.env`)

Run `make setup` to create `.env` from `.env.example` or fill missing values interactively, or `make setup AUTO=1` to accept generated defaults non-interactively:

- Existing non-empty values are never overwritten; changes to an existing `.env` create a mode-`600` backup (`.env.bak.<timestamp>`).
- In `AUTO=1` mode, setup aborts if running containers or an existing database volume are detected; pass `make setup AUTO=1 FORCE=1` to proceed anyway.
- Changing `POSTGRES_*` credentials does **not** alter an already-initialized database volume.
- `DATABASE_URL` is derived automatically in Compose from `POSTGRES_*`. Keep `POSTGRES_PASSWORD` to letters, digits, and `. _ ~ -` (URI-reserved characters `@ : / # ? %` break `DATABASE_URL` and fail `make doctor`).
- Keep `.env` private (mode `600`). PostgreSQL is reachable only inside the Docker network.

| Variable | Required | Notes |
| --- | --- | --- |
| `POSTGRES_USER` | Yes | Database user (default: `pointblank`) |
| `POSTGRES_DB` | Yes | Database name (default: `pointblank`) |
| `POSTGRES_PASSWORD` | Yes | Database password (avoid `@ : / # ? %`) |
| `JWT_SECRET` | Yes | Signs the auth cookie (`openssl rand -hex 32`) |
| `SEED_USER_PASSWORD` | Yes | Password for the 5 dev demo accounts |
| `HTTP_PORT`, `HTTPS_PORT` | No | Overrides default `80`/`443` (regular) or `8080`/`8443` (rootless) |
| `PUBLIC_HOST` | No | Used in `prod`; unset or `localhost` auto-detects LAN IPv4 (`dev` always binds `127.0.0.1`) |
| `FORTY_TWO_ORIGIN`, `FORTY_TWO_CLIENT_ID`, `FORTY_TWO_SECRET` | No | Fill all three to enable optional [42 OAuth login](#optional-42-login) |

### Makefile Commands

Run `make help` at any time to list all documented targets:

| Command | Description |
| --- | --- |
| `make` / `make dev` | Build and start the local development stack (`127.0.0.1` only) with hot reload, then print URLs |
| `make prod` | Build and start the production stack (static Vite build served by Caddy, prod backend deps) exposed on the LAN, then print `Local:` and `Network:` URLs |
| `make setup` | Interactively create or complete `.env` (`make setup AUTO=1` for non-interactive defaults) |
| `make down` | Stop and remove dev and prod containers/networks while keeping persistent volumes |
| `make ps` | List dev and prod containers (including stopped ones) |
| `make logs` | Follow logs of the active stack (overrides: `MODE=dev\|prod`, `S=service`, `N=lines`, e.g. `make logs S=backend N=100`) |
| `make test` | Run all unit tests (frontend + backend) and backend E2E tests in a one-shot dev container |
| `make doctor` | Run Docker, `.env`, Compose config, and container diagnostics |
| `make clean` | Stop both stacks and delete host build outputs (`dist/`, generated Prisma client) |
| `make re` | Run `make clean`, then `make` |
| `make fclean` | Prompt for confirmation, then run `make clean` and remove shared volumes and locally built images (`FORCE=1 make fclean` skips confirmation) |
| `make help` | Print all Makefile targets grouped by section |

### Play on Two Computers (Production LAN Mode)

Development mode (`make dev`) listens strictly on `127.0.0.1`. **Production mode (`make prod`)** publishes ports on all interfaces for remote and LAN play, stops any running dev stack, and auto-detects your host's LAN IPv4 address when `PUBLIC_HOST` is unset or `localhost`.

Only the host computer needs Docker. The second computer only needs Chrome and network access to the host's HTTPS port (`443` on regular Docker, `8443` on rootless Docker, or your `HTTPS_PORT` override):

1. Ensure `.env` exists on the host (`make setup`) with a strong `JWT_SECRET` and private `SEED_USER_PASSWORD`.
2. Start the production stack:
   ```bash
   make prod
   ```
   To specify an explicit IP or hostname (for example, if a VPN is on the default route or for IPv6), override `PUBLIC_HOST`:
   ```bash
   PUBLIC_HOST=192.168.1.42 make prod
   # IPv6 example:
   PUBLIC_HOST=fd00::42 make prod
   ```
3. Open the **`Local:`** URL on the host and the **`Network:`** URL on the second computer (e.g. `https://localhost:8443` and `https://192.168.1.42:8443`), and accept Caddy's self-signed certificate on both machines.
4. Sign in with two separate accounts:
   - Production mode runs Prisma migrations on startup and **does not seed demo accounts**. Register two accounts directly, **or** run `make dev` once beforehand so the shared database volume contains the five seeded accounts (`hasaliho@pointblank.local`, `vpoka@pointblank.local`, etc., using `SEED_USER_PASSWORD`).
5. In the **Lobby**, enter the same room name on both computers: click **Create** on one and **Join** on the other.

### Testing

[Vitest](https://vitest.dev/) runs both **frontend** unit tests (`frontend/src/**/*.test.{ts,tsx}`, using Testing Library and jsdom) and **backend** unit tests (`backend/src/**/*.spec.ts`) without requiring a database. Backend **E2E** tests (`backend/test/**/*.e2e-spec.ts`, using Supertest) boot the NestJS app against a dedicated PostgreSQL database whose name ends in `_test` (automatically derived by appending `_test`, or overridden via `TEST_DATABASE_URL`, and wiped between runs). Socket.IO gateway tests spin up `GameGateway` on a free port with real Socket.IO clients.

```bash
# Run all frontend/backend unit tests and backend E2E tests in Docker
# (Requires .env; stops prod if running and starts the dev db container)
make test

# Run inside an already-running dev stack (frontend/src is mounted in frontend, not backend)
sh scripts/docker-dev.sh dev exec frontend npm test -w @pointblank/frontend
sh scripts/docker-dev.sh dev exec backend npm test -w @pointblank/backend
sh scripts/docker-dev.sh dev exec backend npm run test:e2e

# Run a single backend spec or filter E2E tests by name
sh scripts/docker-dev.sh dev exec backend npx -w @pointblank/backend vitest run src/auth/jwt-auth.guard.spec.ts
sh scripts/docker-dev.sh dev exec backend npx -w @pointblank/backend vitest run --config vitest.config.e2e.mts -t "login"
```

On the host (Node 22), `npm test` runs frontend and backend unit tests directly without a database. Running `npm run test:e2e` on the host requires `DATABASE_URL` (or `TEST_DATABASE_URL`) pointing at PostgreSQL plus Python 3 with Pillow (`python3-pil` or an active venv; `pip install --user` will not work because the backend runs Python in isolated mode). CI runs linting, typechecking, unit tests, and E2E tests in *CI - Lint & Typecheck*.

### Optional 42 Login

Skip this section if you only need email/password authentication.

1. In your [42 Intra OAuth application](https://profile.intra.42.fr/oauth/applications), select the `public` scope and set the redirect URI to `<your-https-origin>/api/auth/42/callback` (e.g. `https://localhost:8443/api/auth/42/callback`, or your LAN origin when using `make prod`).
2. Set all three variables in `.env` (or run `make setup` and opt in to 42 login). Use the exact browser origin with no trailing slash:
   ```dotenv
   FORTY_TWO_ORIGIN=https://localhost:8443
   FORTY_TWO_CLIENT_ID=your-public-application-uid
   FORTY_TWO_SECRET=your-application-secret
   ```
3. Verify `.env` detection with `make doctor`, then restart with `make dev` (or `make prod` for LAN). Check `/api/auth/42/status` to confirm the running backend loaded the expected `origin`, and test an actual 42 sign-in to verify credentials with 42.

To link an existing account, sign in with your password and open **Edit profile** (shared demo accounts cannot link). After rotating `FORTY_TWO_SECRET`, rerun `make dev` or `make prod` so Compose recreates the backend container with the updated value.

<details>
<summary>How the 42 OAuth flow works internally</summary>

- [FortyTwo.tsx](frontend/src/components/FortyTwo.tsx) posts the requested action (`login`, `register`, or `link`) to [forty-two.controller.ts](backend/src/auth/forty-two.controller.ts), which stores the flow state, sets a temporary `HttpOnly` cookie, and returns the 42 authorization URL (with a random `state`) as JSON so the client navigates via `window.location.assign`.
- When 42 redirects back with a short-lived code, the backend validates the cookie and `state` together and consumes the flow once. [FortyTwoService](backend/src/auth/forty-two.service.ts) exchanges the code directly with 42, reads the profile once, and discards the 42 access token.
- New registrations pre-fill the email from 42 and route to [FinishRegistration.tsx](frontend/src/pages/FinishRegistration.tsx) so the user can confirm or edit their username before account creation. Pending flows live in memory for up to 10 minutes per step.
- Login matches strictly by unique `fortyTwoId` (matching emails never merge accounts). Both password and 42 login issue the same JWT session cookie used by HTTP routes and Socket.IO.

</details>

### Public API

On your profile page, open **API key** below recent matches to create, copy, rotate, or revoke a key.

- **Docs:** Open `/api/public/docs` for Swagger UI, or fetch `/api/public/docs-json` for the OpenAPI spec.
- **Auth:** The five `/api/public/v1/*` endpoints authenticate via `X-API-Key`. Managing keys (`/api/users/me/api-keys`) and fetching uploaded avatars still require a login session cookie.
- **Semantics & Limits:** Each account has at most one active key, stored only as a SHA-256 digest. `POST /api/users/me/api-keys` replaces an existing key by default (pass `?create=only` to return `409 Conflict` instead). Logging out keeps the key active. All five operations share a limit of **60 requests per minute per account** (in-memory per backend process; `429` responses include `Retry-After`).

<details>
<summary>Runnable Public API Bash demo (requires curl 7.82+, OpenSSL, jq)</summary>

Set `BASE` to your `Local:` URL. Use `-k` for Caddy's self-signed `tls internal` certificate (in both dev and default prod); omit `-k` only behind a trusted certificate. The script creates two throwaway accounts, exercises all five operations, revokes both keys, and cleans up its temporary cookies.

```bash
(
set -euo pipefail
BASE=https://localhost
API="$BASE/api"
V1="$API/public/v1"
KEYS="$API/users/me/api-keys"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

suffix=$(date +%s)
password=$(openssl rand -hex 16)
account() {
  jq -nc --arg name "$1$suffix" --arg password "$password" \
    '{username:$name, email:($name+"@example.com"), password:$password}'
}
alice=$(account alice)
bob=$(account bob)
A=$(curl -kfsS "$API/auth/register" --json "$alice" | jq -er .id)
B=$(curl -kfsS "$API/auth/register" --json "$bob" | jq -er .id)

# Log in (200), then issue an API key for each user (201)
curl -k -c cookies.txt -fsS "$API/auth/login" --json "$(jq 'del(.username)' <<<"$alice")"
curl -k -c bob.txt -fsS "$API/auth/login" --json "$(jq 'del(.username)' <<<"$bob")"
KEY=$(curl -kfsS -b cookies.txt -X POST "$KEYS" | jq -er .key)
BOB_KEY=$(curl -kfsS -b bob.txt -X POST "$KEYS" | jq -er .key)

# 1. GET user  2-3. POST friend request + accept  4. GET friends
curl -kfsS -H "X-API-Key: $KEY" "$V1/users/$B" | jq
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $KEY" -X POST "$V1/friends/$B"
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $BOB_KEY" -X POST "$V1/friends/$A"
curl -kfsS -H "X-API-Key: $KEY" "$V1/friends" | jq '.friends'

# 5. PUT profile rename, then DELETE friendship (204)
curl -kfsS -H "X-API-Key: $KEY" -X PUT "$V1/users/me" \
  --json "$(jq -nc --arg u "new$suffix" '{username:$u}')" | jq
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $KEY" -X DELETE "$V1/friends/$B"

# Revoke both keys (204); revoked key gets 401
curl -kfsS -w '%{http_code}\n' -b cookies.txt -X DELETE "$KEYS"
curl -kfsS -w '%{http_code}\n' -b bob.txt -X DELETE "$KEYS"
curl -ksS -o /dev/null -w '%{http_code}\n' -H "X-API-Key: $KEY" "$V1/friends"
)
```

</details>

<details>
<summary>Docker architecture, persistent volumes & troubleshooting</summary>

- **Rebuilding:** `make dev` already passes `--build` (`up --build -d --wait`), so simply re-run `make dev` after changing `package.json`, `package-lock.json`, or `Dockerfile`. Changes in `shared/` require restarting the backend container.
- **Entrypoints & seeding:** In `dev`, the backend builds `shared/`, generates the Prisma client, applies migrations, and seeds the 5 demo accounts. In `prod`, the backend runs `prisma migrate deploy` only and never seeds accounts.
- **Shared volumes:** Dev and prod share four external volumes created automatically on startup (`ft_transcendence_db_data`, `ft_transcendence_avatars`, `ft_transcendence_caddy_data`, `ft_transcendence_match_data`). `make down` preserves them; `make fclean` deletes them after confirmation.
- **Diagnostics:** Start troubleshooting with `make doctor`, `make ps`, and `make logs N=80 S=backend`. For direct Compose access with rootless/port detection, use `sh scripts/docker-dev.sh <dev|prod> <compose args>`.
- **Busy ports:** Set `HTTP_PORT` / `HTTPS_PORT` in `.env` (above `1023` on campus workstations) and rerun `make dev` or `make prod`.

More setup detail: [Forgejo Wiki: Local Development & Setup](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Local-Development-Setup).

</details>

### Project Structure

```text
ft_transcendence/
|-- frontend/                # React 19 (Vite 8) + TypeScript + Tailwind CSS 4 + Three.js + Rapier
|-- backend/                 # NestJS 12 + Prisma 7 (auth, users, game, chat, friends, presence, leaderboard, public-api, health)
|-- shared/                  # Shared Zod 4 schemas & TypeScript contracts (game state, socket events, DTOs)
|-- proxy/                   # Caddy 2 dev/prod Caddyfiles and startup entrypoint
|-- scripts/                 # Operational helpers (setup, docker-dev, doctor, test, urls, prompt, lib, makefile-help)
|-- .forgejo/                # Issue templates and CI workflows (lint/typecheck/tests, Prisma, Docker, issue sync)
|-- .github/                 # GitHub mirror issue redirect to Forgejo
|-- Dockerfile               # Multi-stage build (Node 22 dev & backend-prod + Caddy proxy-prod)
|-- docker-compose.yml       # Shared PostgreSQL 16 service and persistent external volumes
|-- docker-compose.dev.yml   # Local development overlay (hot reload, 127.0.0.1 bind)
|-- docker-compose.prod.yml  # Production overlay (static frontend via Caddy, LAN/public bind)
|-- Makefile                 # Primary CLI entry point for setup, dev, prod, tests, logs, and diagnostics
|-- package.json             # npm workspaces root
|-- .env.example             # Documented environment variable template
\-- README.md
```

---

## Team Information

| Login | Assigned Role | Responsibilities |
| --- | --- | --- |
| **hasaliho** | Technical Architect | Coordinate backend architecture and cross-service integration. Maintain the Docker environment, CI, authentication, real-time game gateway, chat, design system, and public API. |
| **vpoka** | Scrum Master | Coordinate sprint planning and resolve blockers. Maintain the core game engine, CPU opponents, player presence, optional 42 OAuth login, and Makefile/setup tooling. |
| **johuber** | Product Owner | Prioritize player-facing flows and verify gameplay against the rules. Own the lobby, in-game HUD, client socket state, social drawer, leaderboard UI, and legal pages. |
| **kmashkoo** | Developer | Build and connect the 3D scene, PS1-style shaders, physics, and audio to live gameplay. Implement the app shell, auth/profile screens, achievement views, and the multi-stage Alpine Docker/Compose setup. |
| **kmautner** | Developer | Design the PostgreSQL/Prisma database schema, user/friendship APIs, match recording, replay logs, and initial leaderboard backend. Create the 3D table, shotgun, and shell models. |

---

## Project Management

- **Task Breakdown & Tracking:** Work is split into scoped tasks on [Forgejo Issues](https://git.42austria.org/hasaliho/ft_transcendence/issues) using our [task template](.forgejo/ISSUE_TEMPLATE/task.md) and assigned by domain/role. The GitHub repository acts as a read-only mirror with automated Forgejo-to-GitHub issue sync (`.forgejo/workflows/sync-issues.yml`) and redirects new issue creation back to Forgejo.
- **Documentation:** Architecture notes, setup guides, git rules, and socket/game contracts are maintained in the [Forgejo Wiki](https://git.42austria.org/hasaliho/ft_transcendence/wiki).
- **Communication & Meetings:** Daily coordination takes place on a private **Discord** server, with a weekly team sync every **Friday at 17:00** to review progress, demo completed flows, and clear blockers.
- **Git & CI Workflow:** Features and fixes are developed on `feat/*` / `fix/*` branches off `dev`, merged into `dev` via pull request after peer review and automated CI checks (`ci-lint-typecheck.yml`, `ci-prisma.yml`, `ci-docker-build.yml`), and promoted from stable `dev` to `main`. See [Git & Branching Workflow](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Git-Workflow).

---

## Technical Stack

| Layer | Technology | Why We Chose It |
| --- | --- | --- |
| **Frontend** | React 19, Vite 8, TypeScript, React Router 7 | Single language across client and server, fast HMR in development, and clean state integration with the 3D canvas and Socket.IO client. |
| **Styling** | Tailwind CSS 4 + custom CSS tokens | Fast utility-first styling backed by a custom light/dark [design system](frontend/src/components/ui/README.md) with zero third-party UI/icon library bloat. |
| **Backend** | NestJS 12 (Express) | Modular dependency-injection architecture that keeps `auth`, `users`, `game`, `chat`, `friends`, `presence`, `leaderboard`, and `public-api` cleanly isolated and testable. |
| **Database & ORM** | PostgreSQL 16 + Prisma 7 | Relational integrity with foreign keys and transactions so match outcomes and player statistics stay consistent; Prisma provides a typed client and versioned migrations. |
| **Shared Contracts** | Zod 4 (`shared/` workspace) | Shared runtime validation and TypeScript types across REST payloads, game state updates, and Socket.IO events. |
| **Real-Time** | Socket.IO 4 | Reliable bidirectional rooms, cookie-authenticated handshakes, ordered game update batches, reconnection snapshots, live presence, and direct-message chat. |
| **3D Graphics & Physics** | Three.js + Rapier (`@dimforge/rapier3d-compat`) | WebGL rendering for custom GLTF models and PS1-style material shaders, paired with deterministic rigid-body physics for ejected shells. |
| **Authentication & Security** | `bcryptjs`, `@nestjs/jwt`, optional 42 OAuth, `@nestjs/throttler` | Password hashing, `HttpOnly`/`Secure`/`SameSite=Lax` JWT session cookies shared by HTTP and WebSockets, plus rate limiting on auth, 42 OAuth, and the public API (alongside custom limiters for avatar uploads and chat). |
| **Reverse Proxy & TLS** | Caddy 2 | Zero-config automatic local HTTPS (`tls internal`) for both `localhost` and LAN `PUBLIC_HOST`, proxying `/api` and `/socket.io` and serving static frontend assets in production. |
| **Testing** | Vitest 5, Testing Library, Supertest | Fast unified test runner across frontend unit tests (jsdom), backend unit/gateway tests, and full PostgreSQL-backed E2E suites. |

---

## Database Schema

PostgreSQL stores relational account, social, match, and statistics data, managed through [backend/prisma/schema.prisma](backend/prisma/schema.prisma) and versioned migrations.

```mermaid
erDiagram
    User ||--o| ApiKey : "has"
    User ||--o| Stats : "has"
    User ||--o{ Friendship : "requests"
    User ||--o{ Friendship : "receives"
    User ||--o{ ChatMessage : "sends"
    User ||--o{ ChatMessage : "receives"
    User ||--o{ Match : "player1 / player2 / winner"

    User {
        uuid id PK
        string email UK
        string username UK
        string seedLogin UK
        string passwordHash
        string fortyTwoId UK
        string avatarUrl
        datetime lastOnline
    }
    ApiKey {
        uuid userId PK, FK
        string keyHash UK
        datetime createdAt
        datetime revokedAt
    }
    Friendship {
        uuid requesterId FK
        uuid targetId FK
        FriendshipStatus status
        datetime created
        datetime updated
    }
    ChatMessage {
        uuid id PK
        uuid senderId FK
        uuid recipientId FK
        string content
        json system
        datetime readAt
        datetime createdAt
    }
    Match {
        uuid id PK
        int seed
        uuid player1Id FK
        uuid player2Id FK
        uuid winnerId FK
        boolean isBotMatch
        MatchStatus status
        datetime startedAt
        datetime finishedAt
    }
    Stats {
        uuid userId UK, FK
        int sp_gamesWon
        int sp_gamesLost
        int sp_shotsFired
        int sp_playtime
        int mp_gamesWon
        int mp_gamesLost
        int mp_shotsFired
        int mp_playtime
    }
```

### Tables & Relationships

Types below follow Prisma notation (`?` indicates nullable). Primary keys on `User`, `Match`, and `ChatMessage` are UUID strings.

| Table | Key Fields & Types | Relationships & Constraints |
| --- | --- | --- |
| `User` | `id String`, `email String`, `username String`, `seedLogin String?`, `passwordHash String?`, `fortyTwoId String?`, `avatarUrl String?`, `created DateTime`, `updated DateTime`, `lastOnline DateTime?` | `email`, `username`, `seedLogin`, and `fortyTwoId` are unique. Accounts can authenticate via password, 42 OAuth, or both. Deleting a user cascades their `ApiKey`, `Stats`, `Friendship`, and `ChatMessage` rows and sets `Match` references to `NULL`. |
| `ApiKey` | `userId String`, `keyHash String`, `createdAt DateTime`, `revokedAt DateTime?` | `userId` is both primary key and foreign key to `User.id` (`onDelete: Cascade`). Rotating a key overwrites the unique SHA-256 `keyHash` in place. |
| `Friendship` | `requesterId String`, `targetId String`, `status FriendshipStatus`, `created DateTime`, `updated DateTime` | Unique ordered pair `(requesterId, targetId)`; indexed on `(targetId, status)`. `FriendshipStatus` is `PENDING`, `ACCEPTED`, or `BLOCKED`. |
| `ChatMessage` | `id String`, `senderId String`, `recipientId String`, `content String`, `system Json?`, `readAt DateTime?`, `createdAt DateTime` | Links sender and recipient (`onDelete: Cascade`). Conversations query both directions; history is capped at 200 messages per conversation and retained for 30 days. |
| `Match` | `id String`, `seed Int`, `player1Id String?`, `player2Id String?`, `winnerId String?`, `isBotMatch Boolean`, `status MatchStatus`, `startedAt DateTime`, `finishedAt DateTime?` | All three user foreign keys are nullable (`onDelete: SetNull`) so CPU opponents require no user row and deleted accounts do not break match history. `MatchStatus` is `STARTING`, `IN_PROGRESS`, `FINISHED`, or `ABORTED`. |
| `Stats` | `userId String`, plus `Int` counters (`gamesWon`, `gamesLost`, `shotsFired`, `playtime` in seconds) split into `sp_*` and `mp_*` | Unique foreign key to `User.id` (`onDelete: Cascade`). Tracks single-player (vs. CPU) and multiplayer statistics separately. |

### Storage Split & Retention

- **PostgreSQL (`ft_transcendence_db_data`):** Stores all six tables above, including the match history shown in the UI and cumulative `Stats`.
- **Replay logs (`ft_transcendence_match_data`, mounted at `/app/match_history`):** Stores per-match JSON replay records (round/shot sequences). On backend startup, both `Match` rows and replay files older than 30 days are cleaned up automatically while aggregate `Stats` are retained.
- **Avatars (`ft_transcendence_avatars`, mounted at `/avatars`):** Stores sanitized WebP avatars (validated via isolated Python/Pillow, up to 2 MiB, static PNG/JPG/WEBP, resized to max 512 px).
- **Dev Seeding:** On startup in `dev`, the backend seeds five demo accounts identified by `seedLogin` and resets their password to `SEED_USER_PASSWORD`. Production never seeds accounts.

---

## Features List

| Feature | Contributors | Description |
| --- | --- | --- |
| **Core Game Engine** | vpoka | Server-authoritative shell magazine, hidden order, public counts, 3 HP damage, self/opponent targeting, and best-of-3 round progression. |
| **Single-Player AI Opponent** | vpoka, hasaliho | Five CPU presets (`clueless`, `easy`, `normal`, `hard`, `gambler`) operating strictly on public match updates with natural turn pacing. |
| **3D Tabletop Scene & 2D Fallback** | kmashkoo (rendering/physics/audio), kmautner (3D models) | Three.js scene with custom GLTF table/shotgun/shell models, Rapier physics, PS1-style material shaders (`onBeforeCompile`), audio, and an automatic 2D fallback when WebGL is unavailable. |
| **Real-Time Multiplayer & Lobby** | hasaliho, johuber, vpoka, kmashkoo | Authenticated Socket.IO lobby rooms, ordered `game:updates` batches, reconnection snapshots, 45 s turn clock, 30 s cumulative away budget, forfeit on leave, and single-seat enforcement across tabs. |
| **Authentication & Profiles** | hasaliho, kmashkoo, kmautner | Email/password registration and login (`bcryptjs` + `HttpOnly` JWT cookie), profile editing, rate-limited avatar upload/decoding, and user profile pages. |
| **Optional 42 OAuth** | vpoka | Register, sign in, or link a 42 identity to an existing account after password confirmation. |
| **Friends & Blocking** | kmautner, vpoka, johuber | Friend requests, acceptance, removal, and blocking with transactional race-condition protection. |
| **Direct-Message Chat & Invites** | hasaliho, johuber, kmashkoo, kmautner, vpoka | Persistent direct messages (200-message cap, 30-day retention), typing indicators, read receipts, system match notifications, and in-chat game invitations. |
| **Real-Time Presence** | vpoka, johuber | Live `online`, `in-game`, and `offline` status across profiles, friends lists, and chat threads. |
| **Statistics, Leaderboards & Achievements** | kmautner, johuber, kmashkoo, hasaliho | Match recording, JSON replay logs, separate SP/MP stats and leaderboards, recent match history, and milestone achievements. |
| **Public API & Swagger Docs** | hasaliho | Five key-authenticated `/api/public/v1/*` operations, 60 req/min rate limiting, key rotation/revocation UI, and OpenAPI/Swagger docs at `/api/public/docs`. |
| **Custom Design System & Theming** | hasaliho, kmashkoo, vpoka | Reusable component library (12 components), custom SVG icons, and light/dark theme tokens with zero external UI libraries. |
| **Privacy Policy & Terms of Service** | johuber, vpoka | Dedicated, accessible legal pages linked from the application footer. |

---

## Modules

### Points Summary

**Proposed for evaluation: 19 points (14 core + 5 bonus), subject to validation.**
Evaluators must validate 14 core points before awarding up to 5 bonus points (maximum score: **19 points**). Three additional modules (**4 points**) are fully implemented as backups in case a claimed module is not validated, and are not counted toward the 19-point total. Two incomplete modules are documented below and excluded.

| Category | Major (2 pts) | Minor (1 pt) | Points |
| --- | ---: | ---: | ---: |
| Core modules (claimed) | 6 | 2 | **14** |
| Bonus modules (claimed) | 2 | 1 | **5** |
| **Total claimed for evaluation** | **8** | **3** | **19** |
| Additional implemented (backup, uncounted) | 1 | 2 | 4 |

### Core Modules (14 Points Claimed)

| Module | Type | Why We Chose It | How It Works | Contributors |
| --- | --- | --- | --- | --- |
| **Web: Frontend and backend frameworks** | Major (2) | Lobby, gameplay, and social screens share player data and benefit from typed full-stack boundaries. | React 19 renders the SPA; NestJS 12 structures the server into feature modules; both share Zod/TypeScript contracts. | All five members |
| **Web: Real-time features** | Major (2) | Both players must see turns, shots, and outcomes immediately and recover cleanly from brief drops. | Cookie-authenticated Socket.IO rooms stream ordered `game:updates` batches and restore state via `game:snapshot` on reconnect. | hasaliho, vpoka, johuber, kmashkoo |
| **Web: User interaction** | Major (2) | Players need profiles, contacts, and messaging to find opponents and coordinate rematches. | Profiles, friend requests/removal/blocking, and persistent direct messages stay available across reloads. | kmautner, hasaliho, kmashkoo, johuber, vpoka |
| **Web: Public API** | Major (2) | External clients can inspect profiles and manage friendships without browser session cookies. | [Five documented operations](#public-api) under `/api/public/v1` authenticate with `X-API-Key` and share a 60 req/min per-account limit. | hasaliho |
| **Web: ORM** | Minor (1) | Every environment needs identical tables, constraints, and repeatable upgrades. | Prisma 7 generates a typed client from `schema.prisma` and applies versioned migrations to PostgreSQL on startup. | kmautner, hasaliho |
| **Web: Custom design system** | Minor (1) | Actions, forms, and status indicators should look and behave consistently in both light and dark modes. | The [component library](frontend/src/components/ui/README.md) provides 12 reusable components, semantic color/typography tokens, and hand-drawn SVG icons. | hasaliho, kmashkoo, vpoka |
| **Gaming: Complete web-based game** | Major (2) | Playing with partial information makes each round tense and replayable. | The server keeps shell order hidden, resolves shots, tracks 3 HP per round, and crowns the first player to 2 round wins. | vpoka, hasaliho, johuber, kmashkoo, kmautner |
| **Gaming: Remote players** | Major (2) | Two players on separate computers should be able to finish a match smoothly, even after a short disconnect. | [Production LAN play](#play-on-two-computers-production-lan-mode) runs over HTTPS with a 45 s turn clock and a 30 s cumulative disconnect budget per player. | hasaliho, johuber, kmashkoo |

### Bonus Modules (5 Points Claimed)

| Module | Type | Why We Chose It | How It Works | Contributors |
| --- | --- | --- | --- | --- |
| **Gaming: Advanced 3D graphics** | Major (2) | A 3D table, shotgun, and ejected shells make each turn easy to follow. | Three.js renders custom GLTF models with Rapier physics and PS1-style material shaders (vertex snapping, color quantization, ordered Bayer dithering). | kmashkoo, kmautner |
| **AI: Game opponent** | Major (2) | Players can practice or play solo whenever a human opponent is unavailable. | Five CPU presets decide shots strictly from public match updates (e.g. `normal` compares shell counts; `gambler` also weighs HP, score, and consecutive blanks). | vpoka, hasaliho |
| **User Management: Game statistics and match history** | Minor (1) | Players want to review recent matches and compare single-player vs. multiplayer progress. | Match recording persists `Match` rows and split `sp_*`/`mp_*` `Stats` counters that power profiles, achievements, and leaderboards. | kmautner, kmashkoo, johuber, hasaliho |

### Additional Implemented Modules (4 Backup Points, Uncounted)

| Module | Type | Why We Chose It | How It Works | Contributors |
| --- | --- | --- | --- | --- |
| **User Management: Standard user management** | Major (2) | Recognizable profiles and live availability help friends know when to invite each other. | Profile editing, WebP avatar uploads (with initials fallback), and live presence (`online` / `in-game` / `offline`) across profiles, friends, and chat. | hasaliho, kmashkoo, kmautner, vpoka, johuber |
| **User Management: Remote authentication** | Minor (1) | 42 students can sign in with their Intra identity without managing another password. | OAuth code exchange matches users by unique `fortyTwoId` and supports linking existing accounts. Requires a [configured 42 app](#optional-42-login). | vpoka |
| **Gaming: Advanced chat** | Minor (1) | Players can challenge friends and track match activity directly inside a conversation. | Supports game invitations, blocking, profile links, saved history, match notifications, typing indicators, and read receipts. | hasaliho, johuber, kmautner, vpoka, kmashkoo |

### Excluded / Incomplete Modules

| Module | Potential Value | Why Considered | Current Status & Limitations | Contributors |
| --- | --- | --- | --- | --- |
| **Gaming: Gamification** | Minor (1) | Milestones give players long-term goals across matches. | Achievements with progress bars and leaderboards are live (2 qualifying mechanics); excluded until a third qualifying mechanic is demonstrated. | kmashkoo, kmautner, johuber |
| **Gaming: Game customization** | Minor (1) | Configurable HP and round counts allow shorter or longer matches. | The backend engine supports custom starting HP, round limits, and shell ranges, but players cannot yet configure them in the UI. | vpoka |

---

## Individual Contributions

### hasaliho

Set up the Docker architecture and CI pipelines, built authentication and session handling, connected lobby rooms to live matches, and implemented the turn clock and reconnection rules. Also built direct-message chat, profile editing, isolated avatar uploads, the design system foundation, and the public API.

- **Challenge - Campus rootless Docker:** On 42 campus workstations, rootless Docker rejected host UIDs during builds and could not bind privileged port `443`. Solved by detecting the active Docker mode at runtime, mapping the container user to `0:0` in rootless mode, and defaulting to ports `8080`/`8443` so both environments work the same way via `make dev`. ([PR #135](https://git.42austria.org/hasaliho/ft_transcendence/pulls/135))

### vpoka

Built the core game engine, integrated it with the game gateway, implemented the five CPU opponent presets, and introduced the game event bus. Implemented optional 42 OAuth (registration, login, and linking), real-time presence tracking across backend and UI, friendship concurrency fixes, dependency upgrades, legal page updates, and the reworked `Makefile`, interactive `.env` setup, and diagnostic/wrapper scripts (`scripts/`).

- **Challenge - Concurrent friend requests:** A delayed friend-request acceptance could overwrite a block. Solved by restricting acceptance to strictly `PENDING` rows and replacing friendships with blocks atomically inside a database transaction, verified with PostgreSQL row-lock concurrency tests. ([PR #143](https://git.42austria.org/hasaliho/ft_transcendence/pulls/143))

### johuber

Built the lobby, in-game HUD, client socket state management, match result screens, social chat/friends drawer, and leaderboard UI. Authored the Privacy Policy and Terms of Service pages.

- **Challenge - Match result without a running snapshot:** When a second browser tab took over an active match and missed the snapshot before the final event, it could remain stuck on the waiting screen. Solved by allowing the client to accept terminal match results when no conflicting match is active and cleanly return to the lobby, backed by unit tests for both missing snapshots and unrelated match events. ([PR #126](https://git.42austria.org/hasaliho/ft_transcendence/pulls/126))

### kmashkoo

Built the Three.js tabletop scene, PS1-style material shaders, Rapier physics integration, and sound effects, and wired live gameplay events into the 3D scene. Implemented the application shell, theming, login/registration screens, profile views, achievements UI, and the multi-stage Alpine `Dockerfile` and `dev`/`prod` Docker Compose rework.

- **Challenge - Safe 3D scene disposal:** Navigating away from a match could attempt to free the Rapier physics world twice, and an error in one cleanup step could leak remaining GPU/physics resources. Solved by guarding physics disposal against double-free and isolating each cleanup step so all resources are reliably released. ([PR #179](https://git.42austria.org/hasaliho/ft_transcendence/pulls/179))

### kmautner

Designed the Prisma/PostgreSQL schema, implemented the user and friendship APIs, match recording, JSON replay logs, and initial leaderboard backend. Modeled the 3D shotgun, shells, and table assets, removed development-only user endpoints, and contributed to project documentation.

- **Challenge - Recording CPU matches without fake users:** CPU opponents have runtime game IDs but no database `User` rows. Solved by making player/winner foreign keys nullable (`onDelete: SetNull`), flagging bot games with `isBotMatch`, and updating only the human player's single-player (`sp_*`) counters to keep practice games separate from multiplayer records. ([PR #110](https://git.42austria.org/hasaliho/ft_transcendence/pulls/110))

---

## Resources

### Documentation & References

- [Project Wiki (Forgejo)](https://git.42austria.org/hasaliho/ft_transcendence/wiki)
- [TypeScript Handbook](https://www.typescriptlang.org/docs/) & [Zod Documentation](https://zod.dev/)
- [React](https://react.dev/), [Vite](https://vite.dev/), & [Tailwind CSS](https://tailwindcss.com/docs)
- [NestJS Documentation](https://docs.nestjs.com/) & [Socket.IO Documentation](https://socket.io/docs/v4/)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/) & [Prisma ORM](https://www.prisma.io/docs)
- [Three.js Documentation](https://threejs.org/docs/) & [Rapier Physics](https://rapier.rs/docs/)
- [Caddy Documentation](https://caddyserver.com/docs/) & [Docker Compose Documentation](https://docs.docker.com/compose/)
- [Vitest Documentation](https://vitest.dev/)

### Acknowledgements

- Game concept inspired by *Buckshot Roulette* by Mike Klubnika.
- Reference PS1-style material shader in [frontend/src/canvas/engine/psx.ts](frontend/src/canvas/engine/psx.ts) adapted from work by **Francisco Cidade** ([fcidade.com](https://fcidade.com) / [fcidade.itch.io](https://fcidade.itch.io)).

### AI Usage Disclosure

As required by the `ft_transcendence` subject, AI coding assistants were used during this project for:

- **Research & Planning:** Comparing stack options against the subject requirements and checking evaluation criteria.
- **Implementation, Debugging & Testing:** Assisting with feature development, refactoring, bug investigation, shell/Makefile tooling, and writing unit/E2E tests (repository history includes AI-assisted commits, including commits with `Co-Authored-By: Claude Opus 5.5` trailers).
- **Documentation:** Auditing and updating this README, schema summaries, and module descriptions against the repository.
- **Learning & Onboarding:** Helping team members transition from C/C++ to TypeScript, React, NestJS, and Prisma.

The team is responsible for all submitted code, architecture decisions, and documentation.
