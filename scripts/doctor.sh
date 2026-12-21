#!/bin/sh
# Usage: sh scripts/doctor.sh
# Prints Docker, .env and Compose diagnostics, running every check even when
# one fails. Exits 1 if any check failed.
set -u

_root=$(
	CDPATH=''
	cd -P -- "$(dirname -- "$0")/.." && pwd
) || exit 1
cd "$_root" || exit 1
. scripts/lib.sh

_status=0
fail() {
	warn "$*"
	_status=1
}

# The mode wrapper selects the right Compose files and fixed project names.
# `config` skips daemon detection, so configuration checks work while Docker is stopped.
_compose() {
	sh scripts/docker-dev.sh "$@"
}

_engine=$(docker version --format '{{.Server.Version}}' 2>/dev/null) || _engine=''
if [ -n "$_engine" ]; then
	info "Docker Engine: $_engine"
else
	fail "Docker Engine: could not read the server version"
fi

_compose_version=$(docker compose version 2>/dev/null) || _compose_version=''
if [ -n "$_compose_version" ]; then
	info "Compose: $_compose_version"
else
	fail "Compose: could not read the Docker Compose version"
fi

if _mode=$(docker_mode); then
	info "Docker mode: $_mode"
else
	fail "Docker mode: could not query the Docker daemon"
fi

if [ ! -e "$ENV_FILE" ]; then
	fail "$ENV_FILE: missing (run make setup)"
elif [ ! -f "$ENV_FILE" ]; then
	fail "$ENV_FILE: not a regular file"
else
	_perm=$(stat -c '%a' "$ENV_FILE" 2>/dev/null || stat -f '%Lp' "$ENV_FILE" 2>/dev/null) || _perm=''
	case $_perm in
		600 | 400) info "$ENV_FILE: present (mode $_perm)" ;;
		'') info "$ENV_FILE: present (mode unknown)" ;;
		*) fail "$ENV_FILE: mode $_perm should be 600" ;;
	esac

	_missing=''
	for _key in $ENV_KEY_REGISTRY; do
		if ! env_has "$_key"; then
			_missing="$_missing $_key"
		else
			_value=$(env_get_value "$_key" 2>/dev/null) || _value=''
			[ -n "$_value" ] || _missing="$_missing $_key"
		fi
	done
	if [ -n "$_missing" ]; then
		fail "Missing .env keys:$_missing"
	else
		info "Registry keys: all set in $ENV_FILE"
	fi

	if env_has DATABASE_URL; then
		warn "DATABASE_URL in $ENV_FILE is ignored by Compose (derived from POSTGRES_*)"
	fi
	_pg_pass=$(env_get_value POSTGRES_PASSWORD 2>/dev/null) || _pg_pass=''
	case $_pg_pass in
		*@* | *:* | */* | *\#* | *\?* | *%*)
			fail "POSTGRES_PASSWORD contains URI-reserved characters (@ : / # ? %) that break the derived DATABASE_URL"
			;;
	esac

	_ft_present=0
	_ft_missing=''
	for _ft_key in FORTY_TWO_CLIENT_ID FORTY_TWO_ORIGIN FORTY_TWO_SECRET; do
		_ft_val=$(env_get_value "$_ft_key" 2>/dev/null) || _ft_val=''
		if [ -n "$_ft_val" ]; then
			_ft_present=$((_ft_present + 1))
		else
			_ft_missing="$_ft_missing $_ft_key"
		fi
	done
	if [ "$_ft_present" -eq 0 ]; then
		info "42 login: disabled (optional)"
	elif [ "$_ft_present" -lt 3 ]; then
		warn "42 login: partially configured (missing:$_ft_missing); stays disabled until all three are set"
	else
		_ft_origin=$(env_get_value FORTY_TWO_ORIGIN 2>/dev/null) || _ft_origin=''
		info "42 login: configured (origin $_ft_origin)"
	fi
fi

for _mode in prod dev; do
	if _compose "$_mode" config --quiet; then
		info "Compose $_mode configuration: OK"
	else
		fail "Compose $_mode configuration: failed"
	fi
done

for _mode in dev prod; do
	case $_mode in
		dev) _display='Dev' ;;
		prod) _display='Prod' ;;
	esac
	info "=== $_display containers ==="
	if ! _compose "$_mode" ps -a; then
		fail "Compose $_mode container status: failed"
	fi
done

exit "$_status"
