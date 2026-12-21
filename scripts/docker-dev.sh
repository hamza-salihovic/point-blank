#!/bin/sh
# Usage: sh scripts/docker-dev.sh dev|prod <docker compose args...>
# Runs the selected stack from the repository root with daemon-aware UID/GID and
# port defaults. `config` works without a reachable Docker daemon.
set -eu

_root=$(CDPATH='' cd -P -- "$(dirname -- "$0")/.." && pwd) || exit 1
cd "$_root" || exit 1
. scripts/lib.sh

mode=${1:-}
case "$mode" in
	dev|prod) shift ;;
	*)
		printf 'usage: %s dev|prod <docker compose args...>\n' "$0" >&2
		exit 2
		;;
esac

# Compose can validate configuration without a daemon; skip detection for that.
if [ "${1:-}" = config ]; then
	exec docker compose -f docker-compose.yml -f "docker-compose.$mode.yml" "$@"
fi

# Without .env, docker-compose.yml fails on required ${POSTGRES_*?:...} vars.
# `down` can tear down the fixed Compose project by name alone.
if [ "${1:-}" = down ] && [ ! -f "$ENV_FILE" ]; then
	exec docker compose -p "pointblank-$mode" "$@"
fi

# The active daemon can change between runs. In rootless mode the host user owns
# the bind mount as 0:0 inside the container, even with a high campus UID.
if ! _docker_mode=$(docker_mode); then
	die "could not reach the Docker daemon"
fi
case "$_docker_mode" in
	rootless)
		export HOST_UID=0 HOST_GID=0
		export DEFAULT_HTTP_PORT=8080 DEFAULT_HTTPS_PORT=8443
		_mode_msg="Docker mode rootless, container UID:GID 0:0"
		;;
	*)
		HOST_UID=$(id -u)
		HOST_GID=$(id -g)
		export HOST_UID HOST_GID
		_mode_msg="Docker mode regular, container UID:GID $HOST_UID:$HOST_GID"
		;;
esac
case "${1:-}" in
	up) info "$_mode_msg" ;;
esac

# Direct compose invocations must find the shared volumes.
# Dev always stays local. Prod is public and advertises an explicit override or
# the detected LAN IPv4 address.
case "${1:-}" in
	up|run|start|restart|create)
		if [ "$mode" = prod ]; then
			_public_host=${PUBLIC_HOST:-}
			if [ -z "$_public_host" ]; then
				_public_host=$(env_get_value PUBLIC_HOST 2>/dev/null || true)
			fi
			case $_public_host in
				'' | localhost)
					_public_host=$(detect_lan_ip 2>/dev/null || true)
					if [ -z "$_public_host" ]; then
						warn "could not detect a LAN IPv4 address; set PUBLIC_HOST in .env"
						_public_host=localhost
					fi
					export PUBLIC_HOST=$_public_host
					;;
			esac
		fi
		for v in ft_transcendence_db_data ft_transcendence_avatars ft_transcendence_caddy_data ft_transcendence_match_data; do
			docker volume create "$v" >/dev/null
		done
		;;
esac

# Compose reads HTTP_PORT and HTTPS_PORT from the shell or .env before the defaults.
exec docker compose -f docker-compose.yml -f "docker-compose.$mode.yml" "$@"
