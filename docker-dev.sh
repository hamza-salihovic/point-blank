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
			echo "Could not detect a LAN IPv4 address. Use your own IP, e.g. PUBLIC_HOST=192.168.1.42 make lan." >&2
			exit 1
			;;
	esac
	printf '%s\n' "$address"
	exit 0
fi

mode=${1:-}
case "$mode" in
	dev|prod) shift ;;
	*)
		echo "usage: docker-dev.sh dev|prod <docker compose args...>" >&2
		exit 2
		;;
esac

# The active daemon can change between runs. In rootless mode the host user owns
# the bind mount as 0:0 inside the container, even with a high campus UID.
security=$(docker info --format '{{json .SecurityOptions}}')
case "$security" in
	*'"name=rootless"'*)
		export HOST_UID=0 HOST_GID=0
		export DEFAULT_HTTP_PORT=8080 DEFAULT_HTTPS_PORT=8443
		printf 'Docker mode rootless, container UID:GID 0:0\n' >&2
		;;
	*)
		HOST_UID=$(id -u)
		HOST_GID=$(id -g)
		export HOST_UID HOST_GID
		printf 'Docker mode regular, container UID:GID %s:%s\n' "$HOST_UID" "$HOST_GID" >&2
		;;
esac

# Direct compose invocations must find the shared volumes.
case "${1:-}" in
	up|run|start|restart|create)
		for v in ft_transcendence_db_data ft_transcendence_avatars ft_transcendence_caddy_data ft_transcendence_match_data; do
			docker volume create "$v" >/dev/null
		done
		;;
esac

# Compose reads HTTP_PORT and HTTPS_PORT from the shell or .env before the defaults.
exec docker compose -f docker-compose.yml -f "docker-compose.$mode.yml" "$@"
