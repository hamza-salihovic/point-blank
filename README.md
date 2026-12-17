*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# ft_transcendence — Point Blank

> **Project Status:** 🚧 **Phase 0 — Walking skeleton**  
> The Docker stack, Prisma schema, seed users, shared game/socket contracts, and the backend auth API (register, login, logout, `/me` with an HttpOnly JWT cookie) are in the repo. The game loop, login UI, 3D scene, and chat are not built yet.

---

## Description

**Point Blank** is a short, high-tension, two-player tabletop web game built around live and blank shotgun shells, inspired by *Buckshot Roulette*.

Two players sit across from each other with a publicly known mix of live and blank shells in a **hidden order**. Each player has **HP**. On your turn you fire at **yourself** or your **opponent** — the next shell in the magazine is consumed:

* **Blank** on the opponent → no damage, turn passes.
* **Blank** on yourself → no damage, **you keep the turn**.
* **Live** → the target loses 1 HP; turn passes (if both still alive).
* A **round** ends when a player reaches **0 HP**. Matches are **best-of-N** rounds.

Presented in a dark, industrial, PS1-era low-poly 3D aesthetic. Items/charges may come later; v1 is the core shotgun loop. Full rules live in the [Forgejo wiki — Point Blank Game Mechanics](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Point-Blank-Mechanics).

### Planned Key Features
* [ ] **Core Game Loop (v1):** 2-player turn-based matches, public shell counts, hidden order, HP damage, best-of-N rounds.
* [ ] **Single-Player vs. AI:** Playable mode against a probability-based AI opponent (uses public counts only).
* [ ] **3D Tabletop Scene:** Low-poly Three.js environment with PS1 dithering shaders.
* [ ] **Real-Time Multiplayer:** Live 1v1 matches over WebSockets with reconnection support.
* [ ] **User & Social System:** Authentication, profiles, avatars, friends list, real-time chat, and match history.
* [x] **Mandatory Legal Pages:** Accessible Privacy Policy and Terms of Service pages.

---

## Instructions

### Prerequisites
* **Docker** & **Docker Compose**, **Make** and **curl**
* **Google Chrome** (latest stable version)

### Quick Start
```bash
# 1. Clone the repository
git clone --branch dev https://git.42austria.org/hasaliho/ft_transcendence.git
cd ft_transcendence

# 2. Start the stack. Make creates .env on the first run.
make up
```

Open the URL printed by `make up`. Caddy serves a local certificate, so Chrome warns on the first visit. The health check is at `/api/health`, use it to check if the backend is running properly.

| Active Docker daemon | Container user | HTTP port | Default site |
| --- | --- | --- | --- |
| Regular | Your UID and GID | 80 | [https://localhost](https://localhost) |
| Rootless (42 campus) | `0:0` maps to your host account | 8080 | [https://localhost:8443](https://localhost:8443) |

To change a port, set `HTTP_PORT` or `HTTPS_PORT` in `.env` and run `make up` again. For example, `HTTPS_PORT=9443` moves the site to `https://localhost:9443`. The HTTP redirect, live reload and backend origins follow the published HTTPS port for both local and LAN access.

On a fresh checkout, Make copies the development settings from `.env.example` and generates a random `JWT_SECRET`. It leaves an existing `.env` alone. If yours predates the auth API, add `JWT_SECRET` with a value from `openssl rand -hex 32`. Keep `.env` private. Postgres is accessible only on the Docker network.

The `Makefile` wraps the common commands. `make up` (or just `make`) starts the stack in the background and waits for the site and API to respond. `make down` stops it. `make test` runs the frontend, backend and end-to-end tests. `make clean` removes the packages and build output but keeps the database, uploaded avatars and npm's download cache, and `make re` runs `clean` and then `up`. `make fclean` also deletes the database, avatars, certificates, and images.

After pulling changes, run `make up`. When `package-lock.json` changes, the `install` service reinstalls dependencies before both app containers restart. App health checks begin after installation finishes. A change to `shared/` or `backend/prisma/` restarts only the backend, which rebuilds shared, regenerates the Prisma client and applies new migrations. The first install needs the network. Later installs reuse npm's download cache. `make test` installs into its own temporary volumes, so it never touches the packages or the Prisma client of a running stack.

`make up` and `make test` detect the active Docker daemon on each run so generated files belong to your host account. They ignore old `HOST_UID` and `HOST_GID` entries in `.env`. Plain `docker compose up` skips detection. For an attached start after setup, use `sh docker-dev.sh up --build`.

The local Make commands skip BuildKit's default provenance metadata so repeated builds of the same dev image can reuse the running containers. Set `BUILDX_NO_DEFAULT_ATTESTATIONS=0` in your shell to keep that metadata. CI builds use Docker's defaults.

### Troubleshooting on a workstation

* Run `make doctor` to check the Docker and Compose versions, daemon mode, container UID and GID, and service status. It also validates the Compose configuration.
* Both `permissions` and `install` should show `Exited (0)` after startup. The `permissions` service checks ownership of the two dependency volumes, the npm cache and the avatars before startup. It has no access to your checkout or database.
* If the image build fails, look at the first error in `make up`. There may be no service logs yet. Once containers start, use `docker compose logs --tail=80 install backend frontend`.
* If a port is busy, set a different one in `.env` and rerun `make up`. On a school PC choose ports above 1023.

More setup detail: [Forgejo wiki — Local Development & Setup](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Local-Development-Setup).

### Play on two computers

Only the host needs Docker. The second computer needs Chrome and access to the host's HTTPS port (443 on regular Docker, 8443 on rootless Docker, or your `HTTPS_PORT` override).

1. **Before sharing the stack**, run `make prepare` on the host if you need to create `.env`. Choose a private `SEED_USER_PASSWORD` for the demo. If `JWT_SECRET` is missing or still `change-me`, generate one with `openssl rand -hex 32`. Share only the demo password with the other player.
2. Run `make lan` on the host. It detects the IPv4 address on the default route and sets `PUBLIC_HOST` for this run. It leaves an existing `.env` unchanged, including older files that only specify `WEB_ORIGIN`.
3. Open the **Ready at** URL on the host and the **LAN** URL on the second computer. For example, rootless Docker prints `https://localhost:8443` and `https://192.168.1.42:8443`. Accept Caddy's local certificate on each computer.
4. Log in with different accounts, for example `hasaliho@pointblank.local` and `vpoka@pointblank.local`, using the demo password. In the Lobby, enter the same room name on both computers. Click **Create** on one computer, then **Join** on the other.

Detection uses `ip` on Linux and `route` and `ipconfig` on macOS. Check the detected address before sharing it. The default route can use a VPN or a public IP. To choose the address yourself, run `PUBLIC_HOST=192.168.1.42 make up` with your own bare IP or hostname. For IPv6, `PUBLIC_HOST=fd00::42 make up` prints a URL with brackets.

Run `make up` to return to the host configured in `.env` (localhost by default), or `make down` to stop the stack.

### Tests

[Vitest](https://vitest.dev/) runs the backend tests. Unit tests (`backend/src/**/*.spec.ts`) need nothing else. E2E tests (`backend/test/**/*.e2e-spec.ts`) boot the whole Nest app against Postgres and use their own database: `DATABASE_URL` with `_test` appended (e.g. `pointblank_test`), created and migrated automatically. Set `TEST_DATABASE_URL` to use another one; its name must end in `_test`, because the suite empties every table. The gateway tests start the real `GameGateway` on a free port and drive it with real Socket.IO clients, so they need no browser and no database.

```bash
# All tests in a temporary container, with the stack running or stopped
make test

# Inside the running stack
docker compose exec backend npm test
docker compose exec backend npm run test:e2e

# One file, or tests whose name matches a pattern
docker compose exec backend npx -w @pointblank/backend vitest run src/auth/jwt-auth.guard.spec.ts
docker compose exec backend npx -w @pointblank/backend vitest run --config vitest.config.e2e.mts -t "login"
```

The same `npm test` / `npm run test:e2e` work on the host (on Node 22, 22.22.3+ is recommended) once `.env` points `DATABASE_URL` at a reachable Postgres. The avatar tests in `test:e2e` also need Pillow for the `python3` on your `PATH`. Install `python3-pil` on Debian or Ubuntu, or install `pillow` in an active virtual environment. `pip install --user` won't work because the backend runs Python in isolated mode. CI runs both in *CI - Lint & Typecheck*.

### Public API demo (#99)

On your profile, open **API key** below recent matches to create, copy, replace or revoke a key. With your login cookie, `GET /api/users/me/api-keys` returns the active key's creation time as `createdAt`, or `null` in that field if no key is active.

Open `/api/public/docs` on the site for Swagger UI, or fetch `/api/public/docs-json` for OpenAPI. Use **Authorize** with the raw key. Only the five v1 operations take `X-API-Key`. A login cookie is required to issue or revoke a key and to fetch uploaded avatars.

Each account has one key. Issuing another replaces it immediately. Save the secret when it is returned because the server only stores its SHA-256 digest. Logging out leaves the key active. The five operations share 60 requests per minute per account, including after rotation. On `429`, wait the number of seconds in `Retry-After`. The single backend process keeps these counters in memory and resets them on restart.

Run this Bash example with curl 7.82+, OpenSSL and jq. Set `BASE` to the URL printed by `make up`. Use `-k` only for the local development certificate. The demo creates two accounts, revokes both keys and removes its temporary cookies.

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

# Use fresh usernames and a throwaway password for each run.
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

# Log in (200), then use each HttpOnly cookie to issue a key (201).
curl -k -c cookies.txt -fsS "$API/auth/login" --json "$(jq 'del(.username)' <<<"$alice")"
curl -k -c bob.txt -fsS "$API/auth/login" --json "$(jq 'del(.username)' <<<"$bob")"
KEY=$(curl -kfsS -b cookies.txt -X POST "$KEYS" | jq -er .key)
BOB_KEY=$(curl -kfsS -b bob.txt -X POST "$KEYS" | jq -er .key)

# Look up Bob (200), send a request (201), and accept it from Bob's side (201).
curl -kfsS -H "X-API-Key: $KEY" "$V1/users/$B" | jq
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $KEY" -X POST "$V1/friends/$B"
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $BOB_KEY" -X POST "$V1/friends/$A"
curl -kfsS -H "X-API-Key: $KEY" "$V1/friends" | jq '.friends'  # 200, includes Bob

# Rename Alice (200) and remove the friendship (204).
curl -kfsS -H "X-API-Key: $KEY" -X PUT "$V1/users/me" \
  --json "$(jq -nc --arg u "new$suffix" '{username:$u}')" | jq
curl -kfsS -w '%{http_code}\n' -H "X-API-Key: $KEY" -X DELETE "$V1/friends/$B"

# Revoke both keys (204). A revoked key gets 401.
curl -kfsS -w '%{http_code}\n' -b cookies.txt -X DELETE "$KEYS"
curl -kfsS -w '%{http_code}\n' -b bob.txt -X DELETE "$KEYS"
curl -ksS -o /dev/null -w '%{http_code}\n' -H "X-API-Key: $KEY" "$V1/friends"
)
```

### Directory Structure

```text
ft_transcendence/
├── frontend/          # React (Vite) + TypeScript + Tailwind CSS
├── backend/           # NestJS + Prisma 7 (auth, users, game, chat, friends)
├── shared/            # Zod contracts for game state and socket events
├── proxy/             # Caddy configuration and startup script
├── .forgejo/          # Issue templates and CI workflows
├── .github/           # GitHub issue redirect to Forgejo
├── docker-compose.yml # Frontend, backend, database, and HTTPS proxy
├── Dockerfile         # Node 22 image used by the frontend and backend
├── package.json       # npm workspaces
├── .env.example       # Environment variable template
└── README.md
```

---

## Team Information

> **5-Person Team Note:** Members hold dual roles (combining a management/lead role with active Developer responsibilities).

| Login | Assigned Role(s) |
| --- | --- |
| **hasaliho** | Not assigned |
| **vpoka** | Not assigned |
| **johuber** | Not assigned |
| **kmashkoo** | Not assigned |
| **kmautner** | Not assigned |

---

## Project Management

* **Task Tracking:** [Forgejo Issues](https://git.42austria.org/hasaliho/ft_transcendence/issues). The GitHub repository is a mirror and redirects issue creation there.
* **Wiki:** [Forgejo Wiki](https://git.42austria.org/hasaliho/ft_transcendence/wiki) (setup, git workflow, game mechanics, socket contracts).
* **Communication Channel:** Discord (private server)
* **Meeting Schedule:** Friday 17h00
* **Git Workflow:** Work on `feat/*` (etc.) from `dev` → PR + review into `dev`; promote stable `dev` → `main`. See [Git & Branching Workflow](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Git-Workflow).

---

## Technical Stack

| Layer | Technology | Status | Why We Chose It |
| --- | --- | --- | --- |
| **Frontend** | React (Vite) + TypeScript | In the repo | Unified language with the backend; pairs with React Three Fiber later. |
| **Styling** | Tailwind CSS | In the repo | Utility styling for the UI. |
| **Backend** | NestJS | In the repo | Modules `auth`, `users`, `game`, `chat`, `friends`, and `presence` exist. Health, the dev user list, auth (`/api/auth/register`, `login`, `logout`, `session`, `me`), profile updates (`PATCH /api/users/me`, include `currentPassword` when changing email), avatar uploads (`POST /api/users/me/avatar`, PNG/JPG/WEBP up to 2 MiB and 16 megapixels, each side 2–16384 px, static images only, saved as WebP up to 512 px, five attempts per minute per user), direct-message chat (`chat:send` / `chat:message` over the shared socket, history at `/api/chat`), and real-time user presence (`presence:update` plus presence on user/friend/chat responses) are implemented. |
| **Database & ORM** | PostgreSQL + Prisma 7 | In the repo | Schema, initial migration, and seed run on startup. |
| **Validation** | Zod | In the repo | Shared game-state and socket-event contracts in `shared/`. |
| **Auth** | bcrypt + JWT (`@nestjs/jwt`) | In the repo | Passwords are hashed with bcrypt. An `HttpOnly`, `Secure`, `SameSite=Lax` cookie holds the JWT. On page load, `GET /api/auth/session` returns the user or 204 for a guest. The protected `/api/auth/me` route still requires a valid session. |
| **Testing** | Vitest + Supertest | In the repo | Unit tests, Socket.IO gateway tests with real clients, and e2e tests against a real Postgres test database. |
| **HTTPS** | Caddy | In the repo | Terminates TLS for `localhost` and `PUBLIC_HOST` on container port 443 and proxies `/api` and `/socket.io` to Nest. |
| **3D Graphics** | Three.js (`@react-three/fiber`) | Not started | Low-poly tabletop and PS1 shaders. |
| **Real-Time** | Socket.io | In progress | `GameGateway` with lobby rooms; a full room starts a match on the real `GameEngine` (#18) using ordered `game:updates` batches and `game:snapshot` on reconnect, and leaving mid-match forfeits via a `match_end` update (#19). `game:shoot` plays a best of 3 with immediate round progression and alternating round openers (#56). The server enforces a turn clock and a cumulative away budget per player, with automatic timeout shots and forfeits (#78). Only logged-in users connect: the handshake checks the session cookie (#41). Event names and payloads are defined in `shared/`. |

---

## Database Schema

The schema lives in `backend/prisma/schema.prisma`. On startup the backend applies pending migrations and seeds five demo accounts. Each has a permanent `seedLogin` so restarting applies `SEED_USER_PASSWORD` to the same account even after a profile edit. If you change a demo account's email, use the new address to log in.

* `User` stores the player's ID, email, username, password hash, optional avatar URL and, for demo accounts, `seedLogin`.
* `ApiKey` stores the current digest, issue time and optional revocation time for one account. Deleting the account removes the row.
* `Friendship`: requester, addressee, status (`PENDING`, `ACCEPTED`, `BLOCKED`)
* `Match`: player1, optional player2, status, optional winner
* `ChatMessage`: sender, recipient, content, timestamp; kept 30 days, at most 200 per conversation
* `Stats`: userId, gamesWon, gamesLost, shotsFired, playtime; Stats are counted separately for singleplayer (bot) and multiplayer matches and prefixed with `sp_` and `mp_` respectively.

---

## Features List

*(🚧 **TODO:** Fill in as features are completed and assign the respective team member logins.)*

| Feature | Status | Assigned Member(s) | Description |
| --- | --- | --- | --- |
| Core Game Logic Prototype | ⏳ Planned | Not assigned | Hidden shell order, public counts, HP damage, self/opponent targeting (see wiki). |
| Authentication & Users | 🚧 In progress | hasaliho | Backend sign up, login (bcrypt), logout, and `/me` with an HttpOnly JWT cookie are done (#21). Sockets authenticate with the same cookie (#41). Login UI (#29), profiles and avatars (#30) are next. |
| 3D Tabletop UI | ⏳ Planned | Not assigned | Three.js scene and PS1 post-processing shaders. |
| Multiplayer & WebSockets | 🚧 In progress | hasaliho | Lobby rooms, match start when a room fills, forfeit and room close on leave (#19); `game:shoot` through a match to the end (#56); each turn has a 45 s clock, and each player 30 s of away time per match across all drops (#25, #78). Players are their session's user, with one seat per user across tabs (#41). Next: the real engine (#18), matchmaking (#24). |
| AI Opponent | ⏳ Planned | Not assigned | Single-player AI opponent logic. |
| Chat & Friends System | 🚧 In progress | hasaliho (chat), kmautner (friends), vpoka (presence) | Direct messaging backend done (#33); friend list (#22) done; real-time user presence tracking backend done (#34). |
| Public API | ✅ Done | vpoka | Five key-authenticated operations, rate limiting and [Swagger demo](#public-api-demo-99) (#99). |
| Privacy Policy & ToS | ✅ Done | johuber | Mandatory accessible legal pages. |

---

## Modules (Target Roadmap)

*(🚧 **TODO:** Confirm final modules during development. Minimum required: **14 points** | Max bonus: **+5 points**.)*

| Category | Module Name | Type | Points | Status | Assigned Member(s) | Implementation Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Web** | Frontend + Backend Frameworks | Major | 2 | 🚧 Scaffolded | All | React (Vite) + NestJS apps are running. No product screens yet. |
| **Web** | Real-time features (WebSockets) | Major | 2 | 🚧 In progress | `[TODO]` | Socket.io gateway with lobby rooms, match start and forfeit; payloads validated with shared Zod contracts in both directions (#19). Sockets authenticate with the session cookie (#41). |
| **Web** | User interaction (Chat, Profiles, Friends) | Major | 2 | ⏳ Planned | `[TODO]` | Direct chat, profiles, friend list |
| **Web** | Use an ORM for the database | Minor | 1 | 🚧 Scaffolded | `[TODO]` | Prisma 7, PostgreSQL, migration, and seed. |
| **Web** | Public API | Major | 2 | ✅ Done | hasaliho | Five operations behind a hashed API key, a shared limit per account and Swagger docs ([demo](#public-api-demo-99), #99). |
| **Gaming** | Complete web-based game | Major | 2 | ⏳ Planned | `[TODO]` | *Point Blank* 1v1 tabletop game |
| **Gaming** | Remote players | Major | 2 | ⏳ Planned | `[TODO]` | Live 1v1 across separate computers + reconnect |
| **Gaming** | Advanced 3D graphics | Major | 2 | ⏳ Planned | `[TODO]` | Three.js + PS1 dithering shaders |
| **AI** | AI Opponent for games | Major | 2 | ⏳ Planned | `[TODO]` | Single-player probability AI |
| **User Mgmt** | Standard user management | Major | 2 | 🚧 In progress | `[TODO]` | Profile updates, avatars, online status (#34 backend done) |
| **User Mgmt** | Game statistics & match history | Minor | 1 | ⏳ Planned | `[TODO]` | Wins/losses, match logs, leaderboard |
| **TOTAL** | **Target Points** |  | **20 pts** | *(14 Req + 5 Bonus, 1 spare)* |  |  |

---

## Individual Contributions

*(🚧 **TODO:** Document each team member's specific features, modules, and technical challenges overcome as the project progresses.)*

* **hasaliho:** `[TODO]`
* **vpoka:** `[TODO]`
* **johuber:** `[TODO]`
* **kmashkoo:** `[TODO]`
* **kmautner:** `[TODO]`

---

## Resources

### Documentation & References

* [Project Wiki (Forgejo)](https://git.42austria.org/hasaliho/ft_transcendence/wiki)
* [TypeScript Handbook](https://www.typescriptlang.org/docs/)
* [React Documentation](https://react.dev/)
* [NestJS Documentation](https://docs.nestjs.com/)
* [Three.js](https://threejs.org/docs/) & [React Three Fiber](https://r3f.docs.pmnd.rs/)
* [Prisma ORM](https://www.prisma.io/docs)

### AI Usage Disclosure

In accordance with the `ft_transcendence` subject guidelines, AI tools are used during this project for:

* **Initial Research & Planning:** Comparing tech stack options against the Version 21.2 subject requirements and structuring the initial `README.md` skeleton.
* **Learning & Onboarding:** Assisting team members transitioning from C/C++ to TypeScript and modern web frameworks.
* *All code and architecture decisions are reviewed, tested, and understood by the team.*
