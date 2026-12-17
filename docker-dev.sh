#!/bin/sh
set -eu

# Ask the host's routing table which IPv4 address it would use. The Linux
# route lookup sends no packets and avoids guessing from a list of adapters.
if [ "${1:-}" = lan-ip ]; then
	if [ "$(uname -s)" = Darwin ]; then
		interface=$(route -n get default 2>/dev/null | awk '$1 == "interface:" { print $2; exit }')
		address=$(ipconfig getifaddr "$interface" 2>/dev/null || true)
	else
		address=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{
			for (i = 1; i < NF; i++) if ($i == "src") { print $(i+1); exit }
		}')
	fi
	case "$address" in
		""|0.*|127.*|*[!0-9.]*)
			echo "Could not detect a LAN IPv4 address. Use your own IP, e.g. PUBLIC_HOST=192.168.1.42 make up." >&2
			exit 1
			;;
	esac
	printf '%s\n' "$address"
	exit 0
fi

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
	# Start only the test prerequisites. Following backend's dependencies would
	# run the installer against the live apps' node_modules after a lockfile change.
	docker compose build backend
	docker compose run --rm --no-deps permissions
	docker compose up -d --wait db
	# Disposable volumes keep npm ci away from the live servers and Prisma's
	# generated files out of Nest's watcher. Keep using the npm download cache.
	set -- run --rm --no-deps -v /app/node_modules -v /app/backend/node_modules \
		-v /app/backend/src/generated backend sh -ec '
		npm ci
		npm run prisma:generate -w @pointblank/backend
		npm test
		npm run test:e2e
	'
fi

# Compose reads HTTP_PORT and HTTPS_PORT from the shell or .env before the defaults.
exec docker compose "$@"
