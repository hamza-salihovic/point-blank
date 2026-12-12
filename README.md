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
* [ ] **Mandatory Legal Pages:** Accessible Privacy Policy and Terms of Service pages.

---

## Instructions

### Prerequisites
* **Docker** & **Docker Compose**
* **Google Chrome** (latest stable version)

### Quick Start
```bash
# 1. Clone the repository
git clone https://git.42austria.org/hasaliho/ft_transcendence.git
cd ft_transcendence

# 2. Set up environment variables
cp .env.example .env

# 3. Run the entire stack with a single command
docker compose up --build
```

Open [https://localhost](https://localhost). Caddy serves a local certificate, so Chrome warns on the first visit. Continue past that warning. The page lists the five seeded users (id and username): `hasaliho`, `vpoka`, `johuber`, `kmashkoo`, and `kmautner`. The same list is at [https://localhost/api/dev/users](https://localhost/api/dev/users). Health check: [https://localhost/api/health](https://localhost/api/health).

The values in `.env.example` are local development defaults, including `SEED_USER_PASSWORD` and `JWT_SECRET`. `.env` is not committed. If your `.env` predates the auth API, add `JWT_SECRET` to it (any long random string, e.g. `openssl rand -hex 32`), otherwise the backend stops with `JWT_SECRET is not set`. Browser traffic enters through HTTPS on port 443. Backend-to-database traffic stays on the Docker network and is not published to the host.

The `Makefile` wraps the common commands. `make up` (or just `make`) starts the stack in the background and waits until the site answers, and `make down` stops it. `make test` runs both test suites. `make clean` removes the packages and build output but keeps the database and npm's download cache, and `make re` runs `clean` and then `up`. `make fclean` also deletes the database, certificates, and images.

The backend container installs the dependencies on its first start, and again whenever `package-lock.json` has changed. The very first install needs the network and takes about 30 seconds. Later ones, after `make clean`, `make re` or a lockfile change, take the packages from npm's download cache (the `npm_cache` volume) and take about 5 seconds. After pulling new packages, restart the stack with `make down` and `make up`.

The dev containers run as your user, so the files they write into the repository (`shared/dist`, `backend/src/generated`, new migrations) belong to you and not to root. `make up` adds your ids to `.env` as `HOST_UID` and `HOST_GID`. Plain `docker compose up` reads them from there, and without them uses 1000, the first user on most Linux systems.

More setup detail: [Forgejo wiki — Local Development & Setup](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Local-Development-Setup).

### Tests

[Vitest](https://vitest.dev/) runs the backend tests. Unit tests (`backend/src/**/*.spec.ts`) need nothing else. E2E tests (`backend/test/**/*.e2e-spec.ts`) boot the whole Nest app against Postgres and use their own database: `DATABASE_URL` with `_test` appended (e.g. `pointblank_test`), created and migrated automatically. Set `TEST_DATABASE_URL` to use another one; its name must end in `_test`, because the suite empties every table. The gateway tests start the real `GameGateway` on a free port and drive it with real Socket.IO clients, so they need no browser and no database.

```bash
# Both suites in a temporary container, with the stack stopped
make test

# Inside the running stack
docker compose exec backend npm test
docker compose exec backend npm run test:e2e

# One file, or tests whose name matches a pattern
docker compose exec backend npx -w @pointblank/backend vitest run src/auth/jwt-auth.guard.spec.ts
docker compose exec backend npx -w @pointblank/backend vitest run --config vitest.config.e2e.mts -t "login"
```

The same `npm test` / `npm run test:e2e` work on the host (on Node 22, 22.22.3+ is recommended) once `.env` points `DATABASE_URL` at a reachable Postgres. CI runs both in *CI - Lint & Typecheck*.

### Directory Structure

```text
ft_transcendence/
├── frontend/          # React (Vite) + TypeScript + Tailwind CSS
├── backend/           # NestJS + Prisma 7 (auth, users, game, chat, friends)
├── shared/            # Zod contracts for game state and socket events
├── proxy/Caddyfile    # HTTPS reverse proxy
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
* **Communication Channel:** `[TODO]`
* **Meeting Schedule:** `[TODO]`
* **Git Workflow:** Work on `feat/*` (etc.) from `dev` → PR + review into `dev`; promote stable `dev` → `main`. See [Git & Branching Workflow](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Git-Workflow).

---

## Technical Stack

| Layer | Technology | Status | Why We Chose It |
| --- | --- | --- | --- |
| **Frontend** | React (Vite) + TypeScript | In the repo | Unified language with the backend; pairs with React Three Fiber later. |
| **Styling** | Tailwind CSS | In the repo | Utility styling for the UI. |
| **Backend** | NestJS | In the repo | Modules `auth`, `users`, `game`, `chat`, and `friends` exist. Health, the dev user list, auth (`/api/auth/register`, `login`, `logout`, `me`) and direct-message chat (`chat:send` / `chat:message` over the shared socket, history at `/api/chat`) are implemented. |
| **Database & ORM** | PostgreSQL + Prisma 7 | In the repo | Schema, initial migration, and seed run on startup. |
| **Validation** | Zod | In the repo | Shared game-state and socket-event contracts in `shared/`. |
| **Auth** | bcrypt + JWT (`@nestjs/jwt`) | In the repo | Passwords hashed with bcrypt; the session is a JWT in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, checked by `JwtAuthGuard`. |
| **Testing** | Vitest + Supertest | In the repo | Unit tests, Socket.IO gateway tests with real clients, and e2e tests against a real Postgres test database. |
| **HTTPS** | Caddy | In the repo | Terminates TLS on `https://localhost` and proxies `/api` and `/socket.io` to Nest. |
| **3D Graphics** | Three.js (`@react-three/fiber`) | Not started | Low-poly tabletop and PS1 shaders. |
| **Real-Time** | Socket.io | In progress | `GameGateway` with lobby rooms; a full room starts a match on the real `GameEngine` (#18) using ordered `game:updates` batches and `game:snapshot` on reconnect, and leaving mid-match forfeits via a `match_end` update (#19). `game:shoot` plays a best of 3 with immediate round progression and alternating round openers (#56). The server enforces a turn clock and a cumulative away budget per player, with automatic timeout shots and forfeits (#78). Only logged-in users connect: the handshake checks the session cookie (#41). Event names and payloads are defined in `shared/`. |

---

## Database Schema

v1 lives in `backend/prisma/schema.prisma`. `docker compose up` applies `backend/prisma/migrations/20261022083000_init` and seeds the five users.

* `User`: id, email, username, passwordHash, optional avatarUrl, wins, losses
* `Friendship`: requester, addressee, status (`PENDING`, `ACCEPTED`, `BLOCKED`)
* `Match`: player1, optional player2, status, optional winner
* `RoundLog`: match, round number, shooter, target, shell (`LIVE` or `BLANK`), whether the round ended
* `ChatMessage`: sender, recipient, content, timestamp; kept 30 days, at most 200 per conversation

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
| Chat & Friends System | 🚧 In progress | hasaliho (chat), kmautner (friends) | Direct messaging backend done (#33); friend list (#22) in review; online status planned. |
| Privacy Policy & ToS | ⏳ Planned | Not assigned | Mandatory accessible legal pages. |

---

## Modules (Target Roadmap)

*(🚧 **TODO:** Confirm final modules during development. Minimum required: **14 points** | Max bonus: **+5 points**.)*

| Category | Module Name | Type | Points | Status | Assigned Member(s) | Implementation Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Web** | Frontend + Backend Frameworks | Major | 2 | 🚧 Scaffolded | All | React (Vite) + NestJS apps are running. No product screens yet. |
| **Web** | Real-time features (WebSockets) | Major | 2 | 🚧 In progress | `[TODO]` | Socket.io gateway with lobby rooms, match start and forfeit; payloads validated with shared Zod contracts in both directions (#19). Sockets authenticate with the session cookie (#41). |
| **Web** | User interaction (Chat, Profiles, Friends) | Major | 2 | ⏳ Planned | `[TODO]` | Direct chat, profiles, friend list |
| **Web** | Use an ORM for the database | Minor | 1 | 🚧 Scaffolded | `[TODO]` | Prisma 7, PostgreSQL, migration, and seed. |
| **Gaming** | Complete web-based game | Major | 2 | ⏳ Planned | `[TODO]` | *Point Blank* 1v1 tabletop game |
| **Gaming** | Remote players | Major | 2 | ⏳ Planned | `[TODO]` | Live 1v1 across separate computers + reconnect |
| **Gaming** | Advanced 3D graphics | Major | 2 | ⏳ Planned | `[TODO]` | Three.js + PS1 dithering shaders |
| **AI** | AI Opponent for games | Major | 2 | ⏳ Planned | `[TODO]` | Single-player probability AI |
| **User Mgmt** | Standard user management | Major | 2 | ⏳ Planned | `[TODO]` | Profile updates, avatars, online status |
| **User Mgmt** | Game statistics & match history | Minor | 1 | ⏳ Planned | `[TODO]` | Wins/losses, match logs, leaderboard |
| **TOTAL** | **Target Points** |  | **18 pts** | *(14 Req + 4 Bonus)* |  |  |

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
