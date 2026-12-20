*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# ft_transcendence — Point Blank

> ✅ **Ready for evaluation** · [**23 module points implemented**](#points-summary)
>
> 14 required · 5 bonus · 4 spare · 19 maximum after validation

---

## Description

**Point Blank** is a short, high-tension, two-player tabletop web game built around live and blank shotgun shells, inspired by *Buckshot Roulette*.

Two players sit across from each other with a publicly known mix of live and blank shells in a **hidden order**. Each player has **HP**. On your turn you fire at **yourself** or your **opponent** — the next shell in the magazine is consumed:

* **Blank** on the opponent → no damage, turn passes.
* **Blank** on yourself → no damage, **you keep the turn**.
* **Live** → the target loses 1 HP; turn passes (if both still alive).
* A **round** ends when a player reaches **0 HP**. Matches are **best-of-N** rounds.

Presented in a dark, industrial, PS1-era low-poly 3D aesthetic. Items/charges may come later; v1 is the core shotgun loop. Full rules live in the [Forgejo wiki — Point Blank Game Mechanics](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Point-Blank-Mechanics).

### Key Features
* [x] **Core Game Loop (v1):** 2-player turn-based matches, public shell counts, hidden order, HP damage, best-of-N rounds.
* [x] **Single-Player vs. AI:** Playable mode against a probability-based AI opponent (uses public match information and cannot see the shell order).
* [x] **3D Tabletop Scene:** Low-poly Three.js environment with PS1 dithering shaders.
* [x] **Real-Time Multiplayer:** Live 1v1 matches over WebSockets with reconnection support.
* [x] **User & Social System:** Authentication, profiles, avatars, friends list, real-time chat, and match history.
* [x] **Statistics, Leaderboards & Achievements:** Match history, player stats, leaderboards, and achievements.
* [x] **Public API:** Five key-authenticated operations with rate limiting and Swagger docs.
* [x] **Mandatory Legal Pages:** Accessible Privacy Policy and Terms of Service pages.

---

## Instructions

### Prerequisites
* **Docker** with the **Docker Compose** plugin supporting `docker compose up --wait`, **Make** and **curl**
* **Google Chrome** (latest stable version)

### Quick Start
```bash
# 1. Clone the repository
git clone --branch dev https://git.42austria.org/hasaliho/ft_transcendence.git
cd ft_transcendence

# 2. Start the dev stack. Make creates .env on the first run.
make            # same as: make dev

# Production stack (Vite build served by Caddy, prod deps only)
make prod
```

Open the URL printed by `make`/`make dev`/`make prod`. Caddy serves a local certificate, so Chrome warns on the first visit. The health check is at `/api/health`, use it to check if the backend is running properly. Only one mode runs at a time: `make dev` stops the prod stack, `make prod` stops the dev stack.

| Active Docker daemon | Container user | HTTP port | Default site |
| --- | --- | --- | --- |
| Regular | Your UID and GID | 80 | [https://localhost](https://localhost) |
| Rootless (42 campus) | `0:0` maps to your host account | 8080 | [https://localhost:8443](https://localhost:8443) |

To change a port, set `HTTP_PORT` or `HTTPS_PORT` in `.env` and run `make` (or `make prod`) again. For example, `HTTPS_PORT=9443` moves the site to `https://localhost:9443`. The HTTP redirect, live reload and backend origins follow the published HTTPS port for both local and LAN access.

On a fresh checkout, Make copies the development settings from `.env.example` and generates a random `JWT_SECRET`. It leaves an existing `.env` alone. If yours predates the auth API, add `JWT_SECRET` with a value from `openssl rand -hex 32`. Keep `.env` private. Postgres is accessible only on the Docker network.

The temporary `Makefile` wraps the common commands. `make` (`make dev`) starts the dev stack with hot reload and waits for the site and API to respond. `make prod` builds the production images (Vite frontend, Nest backend with production dependencies only, Caddy static server) and starts them. `make down` stops both modes. `make lan` runs dev with the detected LAN IPv4 as `PUBLIC_HOST`. `make test` runs unit and e2e tests in the dev image. `make check-42` verifies optional 42 credentials. `make prepare` creates `.env` and the shared volumes. `make doctor` prints Docker/Compose versions, validates both compose configs and lists containers. `make clean` stops the stacks and deletes host build outputs; `make fclean` also removes images, the shared data volumes (including match history), and keeps `.env`.

The dev image contains the installed dependencies (alpine + `openssl`, `procps`, `python3`, `py3-pillow`). Source directories are bind-mounted for hot reload. After changing `package.json`, `package-lock.json` or the `Dockerfile`, rebuild the dev image with `docker compose -f docker-compose.yml -f docker-compose.dev.yml build` before `make dev`. Changes in `shared/` require restarting the backend container. Prisma schema/migration changes are picked up when the backend restarts (`shared` build, `prisma generate`, `migrate deploy`, seed all run in the dev entrypoint). In prod the backend entrypoint runs `prisma migrate deploy` before starting Nest; it does not seed accounts, so accounts already created in dev remain available. The prod image carries the Prisma CLI only for that startup migration job.

Data volumes are shared between dev and prod and keep their existing names (`ft_transcendence_db_data`, `_avatars`, `_caddy_data`, `_match_data`): `make down` never removes them and `make fclean` deletes them explicitly. Match history is stored in the shared `ft_transcendence_match_data` volume, mounted at `/app/match_history` in both modes.

`docker-dev.sh` detects the active Docker daemon on each run (regular or rootless), exports the matching container UID/GID and default ports (80/443 regular, 8080/8443 rootless), and calls `docker compose` with the selected mode: `sh docker-dev.sh dev <compose args>` or `sh docker-dev.sh prod <compose args>`.

### Troubleshooting on a workstation

* `docker compose -f docker-compose.yml -f docker-compose.dev.yml ps -a` (or with `docker-compose.prod.yml`) shows the stack state.
* If the image build fails, look at the first build error from `make` or `make prod`; containers may not exist yet. Build logs are also in `docker compose -f docker-compose.yml -f docker-compose.dev.yml logs --tail=80 proxy backend frontend`.
* If a port is busy, set a different one in `.env` and rerun `make` or `make prod`. On a school PC choose ports above 1023.
* Dev and prod share ports and volumes, so only one mode runs at a time; `make dev`/`make prod` stop the other stack first.

More setup detail: [Forgejo wiki — Local Development & Setup](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Local-Development-Setup).

### Play on two computers

Only the host needs Docker. The second computer needs Chrome and access to the host's HTTPS port (443 on regular Docker, 8443 on rootless Docker, or your `HTTPS_PORT` override).

1. **Before sharing the stack**, run `make dev` once on the host to create `.env`. Choose a private `SEED_USER_PASSWORD` for the demo. If `JWT_SECRET` is missing or still `change-me`, generate one with `openssl rand -hex 32`. Share only the demo password with the other player.
2. Run `make lan` on the host. It detects the IPv4 address on the default route and sets `PUBLIC_HOST` for this run. It leaves an existing `.env` unchanged, including older files that only specify `WEB_ORIGIN`.
3. Open the **Ready at** URL on the host and the **LAN** URL on the second computer. For example, rootless Docker prints `https://localhost:8443` and `https://192.168.1.42:8443`. Accept Caddy's local certificate on each computer.
4. Log in with different accounts, for example `hasaliho@pointblank.local` and `vpoka@pointblank.local`, using the demo password. In the Lobby, enter the same room name on both computers. Click **Create** on one computer, then **Join** on the other.

Detection uses `ip` on Linux and `route` and `ipconfig` on macOS. Check the detected address before sharing it. The default route can use a VPN or a public IP. To choose the address yourself, run `PUBLIC_HOST=192.168.1.42 make dev` with your own bare IP or hostname. For IPv6, `PUBLIC_HOST=fd00::42 make dev` prints a URL with brackets.

Run `make dev` to return to the host configured in `.env` (localhost by default), or `make down` to stop the stack.

### Tests

[Vitest](https://vitest.dev/) runs the backend tests. Unit tests (`backend/src/**/*.spec.ts`) need nothing else. E2E tests (`backend/test/**/*.e2e-spec.ts`) boot the whole Nest app against Postgres and use their own database: `DATABASE_URL` with `_test` appended (e.g. `pointblank_test`), created and migrated automatically. Set `TEST_DATABASE_URL` to use another one; its name must end in `_test`, because the suite empties every table. The gateway tests start the real `GameGateway` on a free port and drive it with real Socket.IO clients, so they need no browser and no database.

```bash
# All tests in the dev image, with the stack running or stopped
make test

# Inside the running dev stack
sh docker-dev.sh dev exec backend npm test
sh docker-dev.sh dev exec backend npm run test:e2e

# One file, or tests whose name matches a pattern
sh docker-dev.sh dev exec backend npx -w @pointblank/backend vitest run src/auth/jwt-auth.guard.spec.ts
sh docker-dev.sh dev exec backend npx -w @pointblank/backend vitest run --config vitest.config.e2e.mts -t "login"
```

The same `npm test` / `npm run test:e2e` work on the host (on Node 22, 22.22.3+ is recommended) once `.env` points `DATABASE_URL` at a reachable Postgres. The avatar tests in `test:e2e` also need Pillow for the `python3` on your `PATH`. Install `python3-pil` on Debian or Ubuntu, or install `pillow` in an active virtual environment. `pip install --user` won't work because the backend runs Python in isolated mode. CI runs both in *CI - Lint & Typecheck*.

### Optional 42 login

Run `make dev` once to create `.env` and see your HTTPS address. Skip this section for password-only login.

1. In your [42 Intra application](https://profile.intra.42.fr/oauth/applications), select the `public` scope. Set the redirect URI to your HTTPS address followed by `/api/auth/42/callback`, for example `https://localhost:8443/api/auth/42/callback`.
2. Remove the old `COMPOSE_FILE` line if you used the previous 42 setup. Copy the three optional settings from [.env.example](.env.example) into `.env`. Use the public application UID and the exact browser origin, including any nonstandard port. Omit the trailing slash.

   ```dotenv
   FORTY_TWO_SECRET_FILE=${HOME}/.config/pointblank/42-secret
   FORTY_TWO_CLIENT_ID=your-public-application-uid
   FORTY_TWO_ORIGIN=https://localhost:8443
   ```

3. Save **only the application secret** in `~/.config/pointblank/42-secret` as one line. Docker Compose mounts this file read-only in the backend as a secret. To create it with private permissions and open it in your editor, run

   ```sh
   mkdir -p ~/.config/pointblank
   touch ~/.config/pointblank/42-secret
   chmod 600 ~/.config/pointblank/42-secret
   "${EDITOR:-nano}" ~/.config/pointblank/42-secret
   ```

4. Run `make dev`. It checks that the backend loaded the settings and prints the login URL. Run `make check-42` to verify the credentials directly with 42. The check discards the application token.

If the buttons are missing, compare the browser address with `FORTY_TWO_ORIGIN`. If 42 rejects the redirect, check the full callback URL from step 1. After replacing the secret, run `make down` followed by `make dev` to mount the new file.

To link an existing account, sign in with your password and open **Edit profile**. Shared demo accounts cannot link.

#### How the code works

- [FortyTwo.tsx](frontend/src/components/FortyTwo.tsx) tells the backend which button you clicked. The [controller](backend/src/auth/forty-two.controller.ts) remembers the action and gives your browser a temporary, secure HttpOnly cookie. The browser goes to 42 with a random value called `state`.
- 42 sends the browser back with a short-lived code. The backend checks the cookie and state together and consumes that request once. [FortyTwoService](backend/src/auth/forty-two.service.ts) exchanges the code and application secret for a token directly with 42. It uses that token to read your profile once. The app does not save the token.
- Registration takes your email from 42. [FinishRegistration](frontend/src/pages/FinishRegistration.tsx) lets you confirm or change the suggested username. Only then does the backend create the user. Pending requests live in memory on one backend for up to ten minutes per step. If the backend restarts, start again.
- Login looks up the unique 42 ID. Matching email addresses never grant access or merge accounts. Linking requires the same signed-in session that confirmed the password. Both login methods issue the usual session cookie, which the app and game sockets already understand.

### Public API demo (#99)

On your profile, open **API key** below recent matches to create, copy, replace or revoke a key. With your login cookie, `GET /api/users/me/api-keys` returns the active key's creation time as `createdAt`, or `null` in that field if no key is active.

Open `/api/public/docs` on the site for Swagger UI, or fetch `/api/public/docs-json` for OpenAPI. Use **Authorize** with the raw key. Only the five v1 operations take `X-API-Key`. A login cookie is required to issue or revoke a key and to fetch uploaded avatars.

Each account has one key. Issuing another replaces it immediately. Save the secret when it is returned because the server only stores its SHA-256 digest. Logging out leaves the key active. The five operations share 60 requests per minute per account, including after rotation. On `429`, wait the number of seconds in `Retry-After`. The single backend process keeps these counters in memory and resets them on restart.

Run this Bash example with curl 7.82+, OpenSSL and jq. Set `BASE` to the URL printed by `make dev` (or `make prod`). Use `-k` only for the local development certificate. The demo creates two accounts, revokes both keys and removes its temporary cookies.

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
├── backend/           # NestJS + Prisma 7 (auth, users, game, chat, friends, presence, leaderboard, public API)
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

| Login | Assigned Role(s) | Internal Title | Responsibilities |
| --- | --- | --- | --- |
| **hasaliho** | Technical Architect | Lufthamza | Coordinate the backend architecture and how the services work together. Maintain the development environment, CI, authentication and real-time game server. |
| **vpoka** | Scrum Master | ViktorGPT | Coordinate planning and follow up on blockers. Maintain game rules, CPU opponents, player presence and 42 sign-in. |
| **johuber** | Product Owner | Overworked | Prioritize player-facing features and check completed flows against the game rules. Own the lobby, in-game display, social drawer and leaderboard interface. |
| **kmashkoo** | Developer | Dj Khaled | Connect gameplay to the 3D scene, physics and audio. Build the application shell, account screens and achievement views. |
| **kmautner** | Developer | Der Brötler | Design the database and maintain the user, friendship and match records. Build the 3D models for the table, shotgun and shells. |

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
| **Frontend** | React (Vite) + TypeScript | In the repo | Unified language with the backend; renders the Three.js game scene. |
| **Styling** | Tailwind CSS | In the repo | Utility styling for the UI. |
| **Backend** | NestJS | In the repo | Modules `auth`, `users`, `game`, `chat`, `friends`, `presence`, `leaderboard` and `public-api` exist. Health, auth (`/api/auth/register`, `login`, `logout`, `session`, `me`), profile updates (`PATCH /api/users/me`, include `currentPassword` when changing email), avatar uploads (`POST /api/users/me/avatar`, PNG/JPG/WEBP up to 2 MiB and 16 megapixels, each side 2–16384 px, static images only, saved as WebP up to 512 px, five attempts per minute per user), direct-message chat (`chat:send` / `chat:message` over the shared socket, history at `/api/chat`), real-time user presence (`presence:update` plus presence on user/friend/chat responses), stats, match history, leaderboards, achievements and the public API are implemented. |
| **Database & ORM** | PostgreSQL + Prisma 7 | In the repo | Schema and initial migration run on startup; the dev startup also seeds demo accounts. |
| **Validation** | Zod | In the repo | Shared game-state and socket-event contracts in `shared/`. |
| **Auth** | bcrypt, JWT (`@nestjs/jwt`) and optional 42 OAuth | In the repo | Passwords are hashed with bcrypt. Password and [42 login](#optional-42-login) share the same session mechanism. An `HttpOnly`, `Secure`, `SameSite=Lax` cookie holds the JWT. On page load, `GET /api/auth/session` returns the user or 204 for a guest. The protected `/api/auth/me` route still requires a valid session. |
| **Testing** | Vitest + Supertest | In the repo | Unit tests, Socket.IO gateway tests with real clients, and e2e tests against a real Postgres test database. |
| **HTTPS** | Caddy | In the repo | Terminates TLS for `localhost` and `PUBLIC_HOST` on container port 443 and proxies `/api` and `/socket.io` to Nest. |
| **3D Graphics** | Three.js | In the repo | Low-poly tabletop, PS1 shaders, GLTF models, Rapier physics. |
| **Real-Time** | Socket.io | In the repo | `GameGateway` with lobby rooms; a full room starts a match on the real `GameEngine` (#18) using ordered `game:updates` batches and `game:snapshot` on reconnect, and leaving mid-match forfeits via a `match_end` update (#19). `game:shoot` plays a best of 3 with immediate round progression and alternating round openers (#56). The server enforces a turn clock and a cumulative away budget per player, with automatic timeout shots and forfeits (#78). Only logged-in users connect: the handshake checks the session cookie (#41). Event names and payloads are defined in `shared/`. |

---

## Database Schema

We chose PostgreSQL because a match, its players and their statistics need to stay consistent. Foreign keys link records to the right accounts, and a transaction lets the recorder save a result and update the players’ counters together. Prisma provides a typed client and versioned migrations.

The [Prisma schema](backend/prisma/schema.prisma) defines six tables. The types below use Prisma notation. A trailing `?` means the field can be null. The `id` fields on `User`, `Match` and `ChatMessage` are string primary keys with UUID defaults.

| Table | Key fields and types | Relationships and constraints |
| --- | --- | --- |
| `User` | `id String`, `email String`, `username String`, `passwordHash String?`, `fortyTwoId String?`, `avatarUrl String?`, `seedLogin String?`, `lastOnline DateTime?` | Email, username and any linked 42 ID are unique. Accounts can use a password, 42 login or both. A user can have many matches, friendships and messages, plus at most one API key row and one statistics row. |
| `ApiKey` | `userId String`, `keyHash String`, `createdAt DateTime`, `revokedAt DateTime?` | `userId` is both the primary key and a foreign key to `User.id`. Rotating a key replaces the unique digest in the same row. |
| `Friendship` | `requesterId String`, `targetId String`, `status FriendshipStatus` | Both IDs reference users. Each ordered pair is unique. Its status is `PENDING`, `ACCEPTED` or `BLOCKED`. |
| `ChatMessage` | `id String`, `senderId String`, `recipientId String`, `content String`, `system Json?`, `createdAt DateTime`, `readAt DateTime?` | Each message links a sender to a recipient. A conversation includes messages in both directions. The history limit is 200 messages per conversation and 30 days. |
| `Match` | `id String`, `seed Int`, `player1Id String?`, `player2Id String?`, `winnerId String?`, `isBotMatch Boolean`, `status MatchStatus`, `startedAt DateTime`, `finishedAt DateTime?` | All three user references are optional. A CPU has no user row. Deleting a user clears their references and preserves the match. |
| `Stats` | `userId String`, with `Int` counters for `gamesWon`, `gamesLost`, `shotsFired` and `playtime` (seconds) | `userId` is a unique foreign key to `User.id`. Each counter has separate `sp_` and `mp_` fields for CPU and multiplayer matches, such as `sp_gamesWon` and `mp_gamesWon`. |

On startup the backend applies pending migrations. In dev it also seeds five demo accounts; prod does not seed and uses any seeded accounts already present in the shared database. The unique `seedLogin` identifies each demo account even after a profile edit. Restarting dev resets its password to `SEED_USER_PASSWORD`. If you change a demo account’s email, sign in with the new address.

---

## Features List

| Feature | Status | Assigned Member(s) | Description |
| --- | --- | --- | --- |
| Core Game Logic | ✅ Done | vpoka | Hidden shell order, public counts, HP damage, self/opponent targeting, best-of-3 rounds (see wiki). |
| Authentication & Users | ✅ Done | hasaliho, kmashkoo | Sign up, login (bcrypt), logout, `/me` with an HttpOnly JWT cookie (#21); sockets authenticate with the same cookie (#41); login/register UI (#29); profile editing and avatar upload (#30); profile page (#103). |
| Optional 42 login | ✅ Done | vpoka | Register or sign in with 42, or link a 42 identity to an existing account after confirming its password. See [setup](#optional-42-login). |
| 3D Tabletop UI | ✅ Done | kmashkoo (rendering), kmautner (3D models) | Three.js scene, PS1 post-processing shaders, GLTF models and Rapier physics. |
| Multiplayer & WebSockets | ✅ Done | hasaliho, johuber, vpoka, kmashkoo | Lobby rooms, match start when a room fills, forfeit and room close on leave (#19); `game:shoot` through a match to the end (#56); 45 s turn clock and 30 s away time per match across drops (#25, #78); reconnect snapshot; one seat per user across tabs (#41). |
| AI Opponent | ✅ Done | vpoka | Five difficulties (`easy`, `normal`, `hard`, `gambler`, `clueless`) with human-like pacing. |
| Chat & Friends System | ✅ Done | hasaliho (chat), kmautner (friends), johuber (ui/ux), vpoka (presence), kmashkoo (chat reconnection) | Direct messages with persisted history (#33, #35); friends list, requests and blocking (#22); chat & friends drawer with game invites; presence in profiles, friends lists and chat (#34, #167). |
| Public API | ✅ Done | hasaliho | Five key-authenticated operations, rate limiting and [Swagger docs](#public-api-demo-99) (#99). |
| Stat tracking & leaderboards | ✅ Done | kmautner, johuber, kmashkoo, hasaliho | Match persistence, user stats, match history, leaderboards and achievements. |
| Privacy Policy & ToS | ✅ Done | johuber | Mandatory accessible legal pages. |

---

## Modules

### Points Summary

| Category | Major modules (2 pts each) | Minor modules (1 pt each) | Points |
| --- | ---: | ---: | ---: |
| Core modules | 6 | 2 | 14 |
| Bonus modules | 2 | 1 | 5 |
| Additional implemented modules | 1 | 2 | 4 |
| **Total implemented** | **9** | **5** | **23** |

The **maximum score is 19 module points**. Evaluators must validate 14 points before awarding up to 5 bonus points. Only fully functional modules count. We excluded gamification and game customization from the total.

### Core demonstration · 14 points proposed

Six major modules and two minor modules cover the game, remote play and the web application that supports them.

| Module | Type and points | Why we chose it | How it works | Contributors |
| --- | --- | --- | --- | --- |
| Web · Frontend and backend frameworks | Major · 2 | The lobby, game and social features share player data and need consistent interfaces. | React renders the screens. NestJS organizes the server into modules. Both use shared TypeScript contracts. | All five members |
| Web · Real-time features | Major · 2 | Both players need to see the same turn and outcome as soon as a shot resolves. | Authenticated Socket.IO connections receive ordered updates for their room. A snapshot restores the match after reconnection. | hasaliho, vpoka, johuber, kmashkoo |
| Web · User interaction | Major · 2 | Players need a way to find opponents and arrange rematches. | Profiles identify players. Friend requests, removal and blocking manage contacts. Direct messages keep the conversation available after a reload. | kmautner, hasaliho, kmashkoo, johuber, vpoka |
| Web · Public API | Major · 2 | External clients can look up players and manage friendships without handling a browser session on each request. | [Five documented operations](#public-api-demo-99) use an API key and share a limit of 60 requests per minute per account. | hasaliho |
| Web · ORM | Minor · 1 | Everyone needs the same tables and relationships after a fresh install or upgrade. | Prisma generates the TypeScript client from one schema and applies versioned migrations to PostgreSQL on startup. | kmautner, hasaliho |
| Web · Custom design system | Minor · 1 | Common actions and status indicators should look and behave consistently across screens. | The [component library](frontend/src/components/ui/README.md) includes more than ten reusable components, shared color and typography settings, and original icons. | hasaliho, kmashkoo, vpoka |
| Gaming · Complete web-based game | Major · 2 | Choosing a target with incomplete information gives both players a meaningful decision on every turn. | The server keeps shell order hidden, resolves shots and tracks HP. The first player to win two rounds wins the match. | vpoka, hasaliho, johuber, kmashkoo, kmautner |
| Gaming · Remote players | Major · 2 | Two players should be able to finish a match on separate computers even after a brief outage. | [LAN play](#play-on-two-computers) uses HTTPS. A 45-second turn clock limits stalling, and each player has 30 seconds of disconnected time across the match. | hasaliho, johuber, kmashkoo |

### Bonus demonstration · up to 5 additional points

| Module | Type and points | Why we chose it | How it works | Contributors |
| --- | --- | --- | --- | --- |
| Gaming · Advanced 3D graphics | Major · 2 | Seeing the table, shells and shotgun makes the consequences of each choice visible. | Three.js renders the custom models. Rapier handles physics. A shader reduces color precision and applies ordered dithering for the retro look. | kmashkoo, kmautner |
| AI · Game opponent | Major · 2 | Players can practice when a second person is unavailable. | Five CPU presets use public match information. For example, Normal compares the remaining shell counts, while Gambler also weighs HP, the score and consecutive blanks fired at itself. | vpoka, hasaliho |
| User Management · Game statistics and match history | Minor · 1 | Players can review recent opponents and compare their progress against people and the CPU separately. | The recorder stores results and counters. Profiles show opponents, dates and outcomes. Achievement progress and leaderboards use those statistics. | kmautner, kmashkoo, johuber, hasaliho |

### Additional implemented modules · 4 points

| Module | Type and points | Why we chose it | How it works | Contributors |
| --- | --- | --- | --- | --- |
| User Management · Standard user management | Major · 2 | A recognizable profile and live status help friends decide whom to invite. | Users can edit profiles and upload avatars. Initials appear when no image is set. Profiles, friends lists and chat display presence. A two-account demo can show how an online friend’s status changes when they enter a match. | hasaliho, kmashkoo, kmautner, vpoka, johuber |
| User Management · Remote authentication | Minor · 1 | Players can use their 42 identity without setting another password. | The backend exchanges the OAuth code with 42 and signs users in by their unique 42 ID. A live demo requires a [configured 42 application](#optional-42-login). | vpoka |
| Gaming · Advanced chat | Minor · 1 | Players can arrange a game from an existing conversation. | Chat supports invitations, blocking, profile links and saved history. The chat thread shows match notifications, typing indicators and read receipts (#184). | hasaliho, johuber, kmautner, vpoka, kmashkoo |

### Incomplete modules · excluded from the total

| Module | Potential value | Why we chose it | Implementation and limits | Contributors |
| --- | --- | --- | --- | --- |
| Gaming · Gamification | Minor · 1 | Milestones give players goals across matches. | Achievements and leaderboards use saved statistics. Progress bars show the next milestone. We count these as two qualifying mechanics and leave the point out until we can demonstrate a third. | kmashkoo, kmautner, johuber |
| Gaming · Game customization | Minor · 1 | Adjustable HP and round limits would let players choose shorter or longer matches. | The engine accepts starting HP, round limits and shell ranges. Players cannot change these settings in the UI. | vpoka |

---

## Individual Contributions

### hasaliho

Set up Docker and CI, built authentication and session handling, connected lobby rooms to live matches, and implemented the turn clock and reconnect rules. Also worked on direct messages, profile editing, avatars, the design system and the public API.

**Campus setup.** On a campus PC, rootless Docker rejected the host user ID during the image build and could not bind port 443. The startup script now detects the Docker mode, maps the container user to the host account and selects ports 8080 and 8443 for rootless Docker. Both environments use `make dev`. ([PR #135](https://git.42austria.org/hasaliho/ft_transcendence/pulls/135))

### vpoka

Built the game engine, integrated it with the game gateway, implemented the CPU opponents and introduced the game event bus. Added 42 registration, login and account linking. Implemented presence tracking on the server and in the UI, fixed friendship races and upgraded dependencies.

**Concurrent friend requests.** A delayed acceptance could undo a block. The service now accepts only requests that are still pending and replaces a friendship with a block in one transaction. Tests use PostgreSQL row locks to reproduce competing requests. ([PR #143](https://git.42austria.org/hasaliho/ft_transcendence/pulls/143))

### johuber

Built the lobby, in-game display, client socket state, match results, social drawer and leaderboard page. Wrote the Privacy Policy and Terms of Service pages.

**A result without a running match.** When a second tab took over a game, it could receive only the final event if the server failed to send the match snapshot. The tab stayed on the waiting screen. The client now accepts that result when it has no conflicting match and displays a way back to the lobby. Tests cover both the missing snapshot and events from unrelated matches. ([PR #126](https://git.42austria.org/hasaliho/ft_transcendence/pulls/126))

### kmashkoo

Built the Three.js scene, retro rendering effects, physics and audio. Connected the scene to live gameplay and implemented the app shell, styling, login, registration, profiles and achievements.

**Cleaning up a 3D scene.** Leaving a scene could try to free a physics world twice, and one cleanup error could prevent the remaining resources from being released. The physics cleanup now checks whether the world was already freed or failed. The scene handles each cleanup step separately so the remaining steps still run. ([PR #179](https://git.42austria.org/hasaliho/ft_transcendence/pulls/179))

### kmautner

Designed the Prisma schema and built the user and friendship APIs, match recording, replay logs and initial leaderboard backend. Created the shotgun, shell and table models, removed the development user endpoint and contributed to the documentation.

**Recording CPU matches.** CPU opponents have game IDs but no database accounts. The recorder stores a null user reference for a CPU, marks the match with `isBotMatch` and updates only the human player’s single-player counters. This keeps practice results separate from multiplayer records. ([PR #110](https://git.42austria.org/hasaliho/ft_transcendence/pulls/110))

---

## Resources

### Documentation & References

* [Project Wiki (Forgejo)](https://git.42austria.org/hasaliho/ft_transcendence/wiki)
* [TypeScript Handbook](https://www.typescriptlang.org/docs/)
* [React Documentation](https://react.dev/)
* [NestJS Documentation](https://docs.nestjs.com/)
* [Three.js](https://threejs.org/docs/) & [Rapier physics](https://rapier.rs/docs/)
* [Prisma ORM](https://www.prisma.io/docs)

### AI Usage Disclosure

In accordance with the `ft_transcendence` subject guidelines, AI tools are used during this project for:

* **Initial Research & Planning:** Comparing technology options against the version 21.2 subject, outlining the README and reviewing the evaluation requirements.
* **Documentation:** Drafting team responsibilities, the database overview, module justifications and challenge summaries from the schema and repository history.
* **Learning & Onboarding:** Assisting team members transitioning from C/C++ to TypeScript and modern web frameworks.
* *All code and architecture decisions are reviewed, tested, and understood by the team.*
