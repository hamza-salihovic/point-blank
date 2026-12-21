# syntax=docker/dockerfile:1

FROM node:22-alpine AS base
# openssl: Prisma generate/migrate engine. procps: Nest CLI tree-kill runs `ps -A -o pid,ppid`.
# python3 + py3-pillow: isolated avatar decoder (WEBP verified on alpine).
RUN apk add --no-cache openssl procps python3 py3-pillow
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
	NODE_OPTIONS=--max-old-space-size=1024

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM base AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
COPY shared/package.json shared/
RUN --mount=type=cache,target=/root/.npm \
	npm ci --omit=dev --omit=optional --no-audit --no-fund \
	-w @pointblank/backend -w @pointblank/shared --include-workspace-root

FROM deps AS build
COPY . .
# prisma.config.ts calls env("DATABASE_URL") even for generate; no connection is made.
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
RUN npm run build -w @pointblank/shared \
	&& npm run prisma:generate -w @pointblank/backend \
	&& npm run build -w @pointblank/backend \
	&& npm run build -w @pointblank/frontend

FROM base AS dev
ARG HOST_UID=1000
ARG HOST_GID=1000
WORKDIR /app
RUN set -e; \
	getent group "$HOST_GID" >/dev/null || addgroup -g "$HOST_GID" dev; \
	getent passwd "$HOST_UID" >/dev/null || \
		adduser -D -u "$HOST_UID" -G "$(getent group "$HOST_GID" | cut -d: -f1)" -h /home/dev -s /bin/sh dev; \
	install -d -o "$HOST_UID" -g "$HOST_GID" /home/dev /app /avatars /app/match_history
COPY --chown=$HOST_UID:$HOST_GID --from=deps /app/node_modules ./node_modules
COPY --chown=$HOST_UID:$HOST_GID . .
ENV HOME=/home/dev
USER $HOST_UID:$HOST_GID
EXPOSE 3000 5173

FROM node:22-alpine AS backend-prod
ARG HOST_UID=1000
ARG HOST_GID=1000
ENV NODE_ENV=production NPM_CONFIG_UPDATE_NOTIFIER=false \
	NODE_OPTIONS=--max-old-space-size=1024
# openssl: Prisma migrate engine at startup. python3 + py3-pillow: isolated avatar decoder.
RUN apk add --no-cache openssl python3 py3-pillow
WORKDIR /app
RUN set -e; \
	getent group "$HOST_GID" >/dev/null || addgroup -g "$HOST_GID" dev; \
	getent passwd "$HOST_UID" >/dev/null || \
		adduser -D -u "$HOST_UID" -G "$(getent group "$HOST_GID" | cut -d: -f1)" -h /home/dev -s /bin/sh dev; \
	install -d -o "$HOST_UID" -g "$HOST_GID" /home/dev /avatars /app/match_history
COPY --chown=$HOST_UID:$HOST_GID --from=prod-deps /app/node_modules ./node_modules
COPY --chown=$HOST_UID:$HOST_GID --from=prod-deps /app/package.json ./package.json
COPY --chown=$HOST_UID:$HOST_GID --from=prod-deps /app/backend/package.json ./backend/package.json
COPY --chown=$HOST_UID:$HOST_GID --from=prod-deps /app/shared/package.json ./shared/package.json
COPY --chown=$HOST_UID:$HOST_GID --from=build /app/backend/dist ./backend/dist
COPY --chown=$HOST_UID:$HOST_GID --from=build /app/shared/dist ./shared/dist
COPY --chown=$HOST_UID:$HOST_GID --from=build /app/backend/src/generated ./backend/src/generated
COPY --chown=$HOST_UID:$HOST_GID backend/prisma ./backend/prisma
COPY --chown=$HOST_UID:$HOST_GID backend/prisma.config.ts ./backend/prisma.config.ts
COPY --chown=$HOST_UID:$HOST_GID backend/docker-entrypoint.prod.sh ./backend/docker-entrypoint.prod.sh
ENV HOME=/home/dev
USER $HOST_UID:$HOST_GID
WORKDIR /app/backend
EXPOSE 3000
CMD ["sh", "docker-entrypoint.prod.sh"]

FROM caddy:2-alpine AS proxy-prod
COPY proxy/Caddyfile.prod /etc/caddy/Caddyfile
COPY proxy/docker-entrypoint.sh /etc/caddy/docker-entrypoint.sh
COPY --from=build /app/frontend/dist /srv
EXPOSE 80 443
CMD ["sh", "/etc/caddy/docker-entrypoint.sh"]
