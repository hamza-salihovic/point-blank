*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# ft_transcendence — Point Blank

> **Project Status:** 🚧 **Phase 0 — Walking skeleton**  
> The Docker stack, Prisma schema, seed users, and shared game/socket contracts are in the repo. The game loop, authentication, 3D scene, and chat are not built yet.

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

The values in `.env.example` are local development defaults, including `SEED_USER_PASSWORD`. `.env` is not committed. Browser traffic enters through HTTPS on port 443. Backend-to-database traffic stays on the Docker network and is not published to the host.

More setup detail: [Forgejo wiki — Local Development & Setup](https://git.42austria.org/hasaliho/ft_transcendence/wiki/Local-Development-Setup).

### Tests

[Vitest](https://vitest.dev/) runs the backend tests (`backend/src/**/*.spec.ts`). The gateway tests start the real `GameGateway` on a free port and drive it with real Socket.IO clients, so they need no browser and no database.

```bash
docker compose exec backend npm test

# One file, or tests whose name matches a pattern
docker compose exec backend npx -w @pointblank/backend vitest run src/game/game.gateway.spec.ts
docker compose exec backend npx -w @pointblank/backend vitest run -t "join_room"
```

`npm test` works on the host as well. CI runs it in *CI - Lint & Typecheck*.

### Manual Socket Test

With the stack running, open [https://localhost/api/dev/socket-test](https://localhost/api/dev/socket-test) in three tabs, one after the other, and keep each tab's DevTools Console open. Each tab is one player: on load it sends `lobby:create_room` and then `lobby:join_room` for `room-123`.

| Tab | Console output |
| --- | --- |
| 1 | `Room created`, `Room updated` with one player, then `Error: You are already in a room` |
| 2 | `Error: Room already exists`, then `Room updated` with two players (tab 1 logs this update too) |
| 3 | `Error: Room already exists`, then `Error: Room is full` |

Use this URL instead of opening `backend/dev/socket-test.html` as a file. A `file://` page has a different origin, so the browser blocks its Socket.IO connection. The URL is not available in production.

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
| **Backend** | NestJS | In the repo | Modules `auth`, `users`, `game`, `chat`, and `friends` exist. Only health and the dev user list are implemented. |
| **Database & ORM** | PostgreSQL + Prisma 7 | In the repo | Schema, initial migration, and seed run on startup. |
| **Validation** | Zod | In the repo | Shared game-state and socket-event contracts in `shared/`. |
| **Testing** | Vitest | In the repo | Unit tests and Socket.IO gateway tests with real clients. |
| **HTTPS** | Caddy | In the repo | Terminates TLS on `https://localhost` and proxies `/api` and `/socket.io` to Nest. |
| **3D Graphics** | Three.js (`@react-three/fiber`) | Not started | Low-poly tabletop and PS1 shaders. |
| **Real-Time** | Socket.io | In progress | `GameGateway` with lobby rooms (#19). Event names and payloads are defined in `shared/`. |

---

## Database Schema

v1 lives in `backend/prisma/schema.prisma`. `docker compose up` applies `backend/prisma/migrations/20261022083000_init` and seeds the five users.

* `User`: id, email, username, passwordHash, optional avatarUrl, wins, losses
* `Friendship`: requester, addressee, status (`PENDING`, `ACCEPTED`, `BLOCKED`)
* `Match`: player1, optional player2, status, optional winner
* `RoundLog`: match, round number, shooter, target, shell (`LIVE` or `BLANK`), whether the round ended
* `ChatMessage`: sender, recipient, content, timestamp

---

## Features List

*(🚧 **TODO:** Fill in as features are completed and assign the respective team member logins.)*

| Feature | Status | Assigned Member(s) | Description |
| --- | --- | --- | --- |
| Core Game Logic Prototype | ⏳ Planned | Not assigned | Hidden shell order, public counts, HP damage, self/opponent targeting (see wiki). |
| Authentication & Users | ⏳ Planned | Not assigned | Sign up, login (hashed/salted), profiles, and avatars. |
| 3D Tabletop UI | ⏳ Planned | Not assigned | Three.js scene and PS1 post-processing shaders. |
| Multiplayer & WebSockets | ⏳ Planned | Not assigned | Remote 1v1 matchmaking and disconnect handling. |
| AI Opponent | ⏳ Planned | Not assigned | Single-player AI opponent logic. |
| Chat & Friends System | ⏳ Planned | Not assigned | Direct messaging, friend list, and online status. |
| Privacy Policy & ToS | ⏳ Planned | Not assigned | Mandatory accessible legal pages. |

---

## Modules (Target Roadmap)

*(🚧 **TODO:** Confirm final modules during development. Minimum required: **14 points** | Max bonus: **+5 points**.)*

| Category | Module Name | Type | Points | Status | Assigned Member(s) | Implementation Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Web** | Frontend + Backend Frameworks | Major | 2 | 🚧 Scaffolded | All | React (Vite) + NestJS apps are running. No product screens yet. |
| **Web** | Real-time features (WebSockets) | Major | 2 | 🚧 In progress | `[TODO]` | Socket.io gateway with lobby rooms; payloads validated with shared Zod contracts (#19). |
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
