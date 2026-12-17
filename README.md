*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# ft_transcendence — Point Blank

> **Project Status:** ✅ **Ready for evaluation**  
> All features are in the repo. Module total: **24 raw points** — **20 points fully done** and **4 points partially done**; bonus capped at +5, so the final score is **19 points**.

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
* [x] **Single-Player vs. AI:** Playable mode against a probability-based AI opponent (uses public counts only).
* [x] **3D Tabletop Scene:** Low-poly Three.js environment with PS1 dithering shaders.
* [x] **Real-Time Multiplayer:** Live 1v1 matches over WebSockets with reconnection support.
* [x] **User & Social System:** Authentication, profiles, avatars, friends list, real-time chat, and match history.
* [x] **Statistics, Leaderboards & Achievements:** Match history, player stats, leaderboards, and achievements.
* [x] **Public API:** Five key-authenticated operations with rate limiting and Swagger docs.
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

### Optional 42 login

Run `make up` once to create `.env` and see your HTTPS address. Skip this section for password-only login.

1. In your [42 Intra application](https://profile.intra.42.fr/oauth/applications), select the `public` scope. Set the redirect URI to your HTTPS address followed by `/api/auth/42/callback`, for example `https://localhost:8443/api/auth/42/callback`.
2. Remove the old `COMPOSE_FILE` line if you used the previous 42 setup. Copy the three optional settings from [.env.example](.env.example) into `.env`. Use the public application UID and the exact browser origin, including any nonstandard port. Omit the trailing slash.

   ```dotenv
   FORTY_TWO_SECRET_FILE=${HOME}/.config/pointblank/42-secret
   FORTY_TWO_CLIENT_ID=your-public-application-uid
   FORTY_TWO_ORIGIN=https://localhost:8443
   ```

3. Save **only the application secret** in `~/.config/pointblank/42-secret` as one line. The frontend shares the project directory, including `.env`. Docker Compose mounts this file read-only in the backend. To create it with private permissions and open it in your editor, run

   ```sh
   mkdir -p ~/.config/pointblank
   touch ~/.config/pointblank/42-secret
   chmod 600 ~/.config/pointblank/42-secret
   "${EDITOR:-nano}" ~/.config/pointblank/42-secret
   ```

4. Run `make up`. It checks that the backend loaded the settings and prints the login URL. Run `make check-42` to verify the credentials directly with 42. The check discards the application token.

If the buttons are missing, compare the browser address with `FORTY_TWO_ORIGIN`. If 42 rejects the redirect, check the full callback URL from step 1. After replacing the secret, run `make down` followed by `make up` to mount the new file.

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

> **5-Person Team Note:** Members hold dual roles (combining a management/lead role with active Developer responsibilities).

| Login | Assigned Role(s) | Internal Title |
| --- | --- | --- |
| **hasaliho** | Technical Architect | Lufthamza |
| **vpoka** | Scrum Master | ViktorGPT |
| **johuber** | Product Owner | Overworked |
| **kmashkoo** | Developer | Dj Khaled |
| **kmautner** | Developer | Der Brötler |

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
| **Database & ORM** | PostgreSQL + Prisma 7 | In the repo | Schema, initial migration, and seed run on startup. |
| **Validation** | Zod | In the repo | Shared game-state and socket-event contracts in `shared/`. |
| **Auth** | bcrypt + JWT (`@nestjs/jwt`) | In the repo | Passwords are hashed with bcrypt. An `HttpOnly`, `Secure`, `SameSite=Lax` cookie holds the JWT. On page load, `GET /api/auth/session` returns the user or 204 for a guest. The protected `/api/auth/me` route still requires a valid session. |
| **Testing** | Vitest + Supertest | In the repo | Unit tests, Socket.IO gateway tests with real clients, and e2e tests against a real Postgres test database. |
| **HTTPS** | Caddy | In the repo | Terminates TLS for `localhost` and `PUBLIC_HOST` on container port 443 and proxies `/api` and `/socket.io` to Nest. |
| **3D Graphics** | Three.js | In the repo | Low-poly tabletop, PS1 shaders, GLTF models, Rapier physics. |
| **Real-Time** | Socket.io | In the repo | `GameGateway` with lobby rooms; a full room starts a match on the real `GameEngine` (#18) using ordered `game:updates` batches and `game:snapshot` on reconnect, and leaving mid-match forfeits via a `match_end` update (#19). `game:shoot` plays a best of 3 with immediate round progression and alternating round openers (#56). The server enforces a turn clock and a cumulative away budget per player, with automatic timeout shots and forfeits (#78). Only logged-in users connect: the handshake checks the session cookie (#41). Event names and payloads are defined in `shared/`. |

---

## Database Schema

The schema lives in `backend/prisma/schema.prisma`. On startup the backend applies pending migrations and seeds five demo accounts. Each has a permanent `seedLogin` so restarting applies `SEED_USER_PASSWORD` to the same account even after a profile edit. If you change a demo account's email, use the new address to log in.

* `User` stores the player's ID, email, username, optional password hash, optional unique 42 ID, optional avatar URL and, for demo accounts, `seedLogin`.
* `ApiKey` stores the current digest, issue time and optional revocation time for one account. Deleting the account removes the row.
* `Friendship`: requester, addressee, status (`PENDING`, `ACCEPTED`, `BLOCKED`)
* `Match`: player1, optional player2, status, optional winner
* `ChatMessage`: sender, recipient, content, timestamp; kept 30 days, at most 200 per conversation
* `Stats`: userId, gamesWon, gamesLost, shotsFired, playtime; Stats are counted separately for singleplayer (bot) and multiplayer matches and prefixed with `sp_` and `mp_` respectively.

---

## Features List

| Feature | Status | Assigned Member(s) | Description |
| --- | --- | --- | --- |
| Core Game Logic | ✅ Done | vpoka | Hidden shell order, public counts, HP damage, self/opponent targeting, best-of-3 rounds (see wiki). |
| Authentication & Users | ✅ Done | hasaliho, kmashkoo | Sign up, login (bcrypt), logout, `/me` with an HttpOnly JWT cookie (#21); sockets authenticate with the same cookie (#41); login/register UI (#29); profile editing and avatar upload (#30); profile page (#103). |
| 3D Tabletop UI | ✅ Done | kmashkoo (rendering), kmautner (3D models) | Three.js scene, PS1 post-processing shaders, GLTF models and Rapier physics. |
| Multiplayer & WebSockets | ✅ Done | hasaliho, johuber | Lobby rooms, match start when a room fills, forfeit and room close on leave (#19); `game:shoot` through a match to the end (#56); 45 s turn clock and 30 s away time per match across drops (#25, #78); reconnect snapshot; one seat per user across tabs (#41). |
| AI Opponent | ✅ Done | vpoka | Five difficulties (`easy`, `normal`, `hard`, `gambler`, `clueless`) with human-like pacing. |
| Chat & Friends System | ✅ Done | hasaliho (chat), kmautner (friends), johuber (ui/ux), vpoka (presence) | Direct messages with persisted history (#33, #35); friends list, requests and blocking (#22); chat & friends drawer with game invites; presence tracking backend (#34). |
| Public API | ✅ Done | hasaliho | Five key-authenticated operations, rate limiting and [Swagger docs](#public-api-demo-99) (#99). |
| Stat tracking & leaderboards | ✅ Done | kmautner, johuber | Match persistence, user stats, match history, leaderboards and achievements. |
| Privacy Policy & ToS | ✅ Done | johuber | Mandatory accessible legal pages. |

---

## Modules

Major = 2 pts, Minor = 1 pt. Minimum required: **14 points**; extra points count as bonus up to **+5**.

**20 points are fully done; 4 points are partially done. Raw total: 24 points, final score capped at 19.**

| Category | Module Name | Type | Points | Status | Assigned Member(s) | Implementation Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Web** | Frontend + Backend Frameworks | Major | 2 | ✅ Done | All | React (Vite) + NestJS apps. |
| **Web** | Real-time features (WebSockets) | Major | 2 | ✅ Done | kmashkoo, johuber | Socket.io gateways with lobby rooms, match start, forfeit and presence; shared Zod event contracts; cookie-authenticated handshake (#19, #41). |
| **Web** | User interaction (Chat, Profiles, Friends) | Major | 2 | ✅ Done | kmautner, kmashkoo, johuber | Direct chat with history, profile page, friend requests, friend list and blocking. |
| **Web** | Public API | Major | 2 | ✅ Done | hasaliho | Five operations (GET/PUT/POST/DELETE) behind a hashed API key, shared 60 req/min limit and Swagger docs ([demo](#public-api-demo-99), #99). |
| **Web** | Use an ORM for the database | Minor | 1 | ✅ Done | kmautner | Prisma 7, PostgreSQL, migration, and seed. |
| **Web** | Custom design system | Minor | 1 | ✅ Done | hasaliho, kmashkoo | Color tokens, typography, hand-drawn icons and 11 reusable components. |
| **Gaming** | Complete web-based game | Major | 2 | ✅ Done | kmashkoo, vpoka | *Point Blank* 1v1 tabletop game. |
| **Gaming** | Remote players | Major | 2 | ✅ Done | hasaliho | Live 1v1 across separate computers + reconnect, turn clock and away budget. |
| **Gaming** | Advanced 3D graphics | Major | 2 | ✅ Done | kmashkoo, kmautner | Three.js scene, PS1 shaders, GLTF models and Rapier physics. |
| **Gaming** | Gamification | Minor | 1 | ✅ Done | kmashkoo, kmautner, johuber | Achievements page, leaderboards and stats progression. |
| **AI** | AI Opponent for games | Major | 2 | ✅ Done | vpoka | Single-player probability AI with five difficulties. |
| **User Mgmt** | Game statistics & match history | Minor | 1 | ✅ Done | kmautner | Wins/losses, match logs, profile match history, leaderboard. |
| **Gaming** | Advanced chat | Minor | 1 | 🟡 Partially done | hasaliho, johuber | Blocking, game invites from chat, profile links and persisted history done; typing indicators and read receipts not in the UI yet. |
| **Gaming** | Game customization | Minor | 1 | 🟡 Partially done | vpoka | Engine accepts `startingHp`, `maxRounds`, `minShells` and `maxShells`; no user-facing controls yet. |
| **User Mgmt** | Standard user management | Major | 2 | 🟡 Partially done | hasaliho | Profile updates, avatar upload and profile page done; online status backend done but not displayed in the UI yet. |
| **TOTAL** | **Raw points** |  | **24 pts** | *(20 done + 4 partial; final score capped at 19)* |  |  |

---

## Individual Contributions

* **hasaliho:** Docker/CI and repo setup; authentication and sessions; lobby/game wiring, turn clock and away budget; direct chat backend; profile editing/avatar backend; design system; public API; throttling and fixes.
* **vpoka:** Core game engine and gateway integration; AI opponent; presence tracking backend; friends service concurrency fixes; game event bus; dependency upgrades.
* **johuber:** Privacy Policy/Terms pages; lobby page; 2D game HUD; socket state store; chat & friends drawer; leaderboard page; match result handling.
* **kmashkoo:** Three.js/PS1 scene and physics; playable game demo and audio; frontend styling and app shell; login/register UI; profile page; achievements page; bug fixes.
* **kmautner:** 3D models (shotgun, shells, table); database setup and Prisma schema; users API; friends API; match persistence and logs; initial leaderboard backend; dev endpoint removal; README updates.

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

* **Initial Research & Planning:** Comparing tech stack options against the Version 21.2 subject requirements and structuring the initial `README.md` skeleton.
* **Learning & Onboarding:** Assisting team members transitioning from C/C++ to TypeScript and modern web frameworks.
* *All code and architecture decisions are reviewed, tested, and understood by the team.*
