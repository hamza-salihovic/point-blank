#!/bin/sh
set -eu

# The active daemon can change between runs. In rootless mode the host user owns
# the bind mount as 0:0 inside the container, even with a high campus UID.
security=$(docker info --format '{{json .SecurityOptions}}')
case "$security" in
	*'"name=rootless"'*)
		mode=rootless
		export HOST_UID=0 HOST_GID=0
		export DEFAULT_HTTP_PORT=8080 DEFAULT_HTTPS_PORT=8443
		;;
	*)
		mode=regular
		HOST_UID=$(id -u)
		HOST_GID=$(id -g)
		export HOST_UID HOST_GID
		;;
esac

printf 'Docker mode %s, container UID:GID %s:%s\n' "$mode" "$HOST_UID" "$HOST_GID" >&2

# A timestamped attestation changes the local image ID even on a full cache hit.
# Keep unchanged dev containers running. Leave CI and explicit builds alone.
case "${1:-}" in
	up|test) export BUILDX_NO_DEFAULT_ATTESTATIONS="${BUILDX_NO_DEFAULT_ATTESTATIONS:-1}" ;;
esac

# docker-compose.yml puts these checksums in labels, and Compose recreates a container whose
# labels changed. Both apps need fresh dependencies. Only the backend builds shared and runs Prisma.
DEV_LOCK_CHECKSUM=$(cksum < package-lock.json)
# cksum includes file paths, so renames count. Sort to ignore directory traversal order.
backend_inputs=$(find shared/src shared/package.json shared/tsconfig.json backend/prisma backend/prisma.config.ts \
	-type f -exec cksum {} +)
DEV_BACKEND_CHECKSUM=$(printf '%s\n' "$backend_inputs" | LC_ALL=C sort | cksum)
export DEV_LOCK_CHECKSUM DEV_BACKEND_CHECKSUM

if [ "${1:-}" = test ]; then
	# compose run --build starts dependencies before it builds the requested image.
	# The permissions service already needs that image on a clean checkout.
	docker compose build backend
	# Disposable volumes keep npm ci away from the live servers and Prisma's
	# generated files out of Nest's watcher. Keep using the npm download cache.
	set -- run --rm -v /app/node_modules -v /app/backend/node_modules \
		-v /app/backend/src/generated backend sh -ec '
		npm ci
		npm run prisma:generate -w @pointblank/backend
		npm test
		npm run test:e2e
	'
fi

# Compose reads HTTP_PORT and HTTPS_PORT from the shell or .env before the defaults.
exec docker compose "$@"
