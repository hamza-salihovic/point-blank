*This project has been created as part of the 42 curriculum by hasaliho, vpoka, johuber, kmashkoo, kmautner.*

# ft_transcendence — Point Blank

> **Project Status:** 🚧 **Phase 0 — Planning & Early Prototype**  
> *(Learning TypeScript, setting up the repository, and building the core game state machine before full 3D and multiplayer integration.)*

---

## Description

**Point Blank** is a short, high-tension, two-player tabletop web game built around live and blank shotgun shells, inspired by *Buckshot Roulette*. 

Two players sit across from each other with a publicly known mix of live and blank shells placed face-down in a hidden order. On each turn, a player chooses one remaining shell and picks a target: themselves or their opponent. A blank shell passes the turn, while a live shell ends the round immediately. Presented in a dark, industrial, PS1-era low-poly 3D aesthetic.

### Planned Key Features
* [ ] **Core Game Loop (v1):** 2-player turn-based matches, known shell counts, hidden order, best-of-N rounds.
* [ ] **Single-Player vs. AI:** Playable mode against a probability-based AI opponent.
* [ ] **3D Tabletop Scene:** Low-poly Three.js environment with PS1 dithering shaders.
* [ ] **Real-Time Multiplayer:** Live 1v1 matches over WebSockets with reconnection support.
* [ ] **User & Social System:** Authentication, profiles, avatars, friends list, real-time chat, and match history.
* [ ] **Mandatory Legal Pages:** Accessible Privacy Policy and Terms of Service pages.

---

## Instructions

*(🚧 Note: Containerized deployment and environment files will be added as the backend and frontend are scaffolded.)*

### Prerequisites
* **Docker** & **Docker Compose**
* **Node.js** (LTS) & **npm**
* **Google Chrome** (latest stable version)

### Quick Start (Target Setup)
```bash
# 1. Clone the repository
git clone <repository_url> ft_transcendence
cd ft_transcendence

# 2. Set up environment variables
cp .env.example .env

# 3. Run the entire stack with a single command
docker compose up --build

```

### Planned Directory Structure

```text
ft_transcendence/
├── frontend/          # [TODO] React (Vite) + TypeScript + Three.js + Tailwind CSS
├── backend/           # [TODO] NestJS + Socket.io + Prisma
├── shared/            # [TODO] Shared TypeScript types, Zod schemas & game rules
├── docker-compose.yml # [TODO] Single-command deployment (Frontend, Backend, DB, HTTPS Proxy)
├── .env.example       # [TODO] Environment variable template
└── README.md

```

---

## Team Information

> **4-Person Team Note:** Members hold dual roles (combining a management/lead role with active Developer responsibilities).

| Login | Assigned Role(s) | Responsibilities |
| --- | --- | --- |
| **`<login1>`** | **Product Owner (PO)** & Developer | Defines product vision, maintains the backlog, prioritizes features, and validates completed work. |
| **`<login2>`** | **Project Manager (PM)** & Developer | Organizes team syncs, tracks progress and deadlines, manages communication, and removes blockers. |
| **`<login3>`** | **Technical Lead / Architect** & Developer | Defines technical architecture, oversees stack decisions, ensures code quality, and reviews critical PRs. |
| **`<login4>`** | **Developer** | Implements assigned features and modules, participates in code reviews, tests, and documents work. |

---

## Project Management

* **Task Tracking:** `[TODO: e.g., GitHub Issues / GitHub Projects / Trello]`
* **Communication Channel:** `[TODO: e.g., Discord / Slack]`
* **Meeting Schedule:** `[TODO: e.g., Weekly syncs every Monday]`
* **Git Workflow:** Feature branches + Pull Request reviews before merging to `main`.

---

## Technical Stack (Planned)

| Layer | Planned Technology | Why We Chose It |
| --- | --- | --- |
| **Frontend** | React (Vite) + TypeScript | Unified language with backend; pairs cleanly with React Three Fiber. |
| **3D Graphics** | Three.js (`@react-three/fiber`) | Renders the low-poly tabletop and custom PS1 shaders in the browser. |
| **Styling** | Tailwind CSS | Fast, responsive utility styling for dark industrial 2D UI menus. |
| **Backend** | NestJS (Node.js + TypeScript) | Modular architecture (`Auth`, `Game`, `Chat`, `Users`) ideal for a 4-person team. |
| **Real-Time** | Socket.io | Handles live turn events, rooms, and automatic player reconnection. |
| **Database & ORM** | PostgreSQL + Prisma | Relational schema integrity with type-safe ORM queries. |
| **Validation & HTTPS** | Zod + Caddy (or Nginx) | Shared frontend/backend input validation and mandatory HTTPS reverse proxy. |

---

## Database Schema

*(🚧 **TODO:** Update with final tables, fields, and relations Diagram/ERD once `schema.prisma` is initialized.)*

Planned core entities:

* `User` (id, email, username, passwordHash, avatarUrl, stats)
* `Friendship` (requesterId, addresseeId, status)
* `Match` & `RoundLog` (match status, players, round history, winnerId)
* `ChatMessage` (senderId, recipientId, content, timestamp)

---

## Features List

*(🚧 **TODO:** Fill in as features are completed and assign the respective team member logins.)*

| Feature | Status | Assigned Member(s) | Description |
| --- | --- | --- | --- |
| Core Game Logic Prototype | ⏳ Planned | `<login>` | Turn-based shell shuffling and target resolution in TypeScript. |
| Authentication & Users | ⏳ Planned | `<login>` | Sign up, login (hashed/salted), profiles, and avatars. |
| 3D Tabletop UI | ⏳ Planned | `<login>` | Three.js scene and PS1 post-processing shaders. |
| Multiplayer & WebSockets | ⏳ Planned | `<login>` | Remote 1v1 matchmaking and disconnect handling. |
| AI Opponent | ⏳ Planned | `<login>` | Single-player AI opponent logic. |
| Chat & Friends System | ⏳ Planned | `<login>` | Direct messaging, friend list, and online status. |
| Privacy Policy & ToS | ⏳ Planned | `<login>` | Mandatory accessible legal pages. |

---

## Modules (Target Roadmap)

*(🚧 **TODO:** Confirm final modules during development. Minimum required: **14 points** | Max bonus: **+5 points**.)*

| Category | Module Name | Type | Points | Status | Assigned Member(s) | Implementation Notes |
| --- | --- | --- | --- | --- | --- | --- |
| **Web** | Frontend + Backend Frameworks | Major | 2 | ⏳ Planned | All | React (Vite) + NestJS |
| **Web** | Real-time features (WebSockets) | Major | 2 | ⏳ Planned | `[TODO]` | Socket.io Gateways |
| **Web** | User interaction (Chat, Profiles, Friends) | Major | 2 | ⏳ Planned | `[TODO]` | Direct chat, profiles, friend list |
| **Web** | Use an ORM for the database | Minor | 1 | ⏳ Planned | `[TODO]` | Prisma ORM + PostgreSQL |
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

* **`<login1>`:** `[TODO: List implemented modules, features, and challenges solved]`
* **`<login2>`:** `[TODO: List implemented modules, features, and challenges solved]`
* **`<login3>`:** `[TODO: List implemented modules, features, and challenges solved]`
* **`<login4>`:** `[TODO: List implemented modules, features, and challenges solved]`

---

## Resources

### Documentation & References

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

```

```
