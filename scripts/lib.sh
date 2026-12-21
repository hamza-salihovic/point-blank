# shellcheck shell=sh
# Shared helpers for the scripts in this folder.
# Source this file, do not execute it: . scripts/lib.sh
# It sets no shell options; each calling script chooses its own (set -eu).

# Path of the env file the env_* helpers read. Tests can point it elsewhere.
ENV_FILE=${ENV_FILE:-.env}

# Required keys scripts/setup.sh fills and Compose reads. Space-separated for
# plain POSIX loops: for key in $ENV_KEY_REGISTRY; do ...
# shellcheck disable=SC2034
ENV_KEY_REGISTRY='POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD JWT_SECRET SEED_USER_PASSWORD'

# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------

# _log COLOR TAG MESSAGE...
# Prints "TAG MESSAGE" to stderr, with TAG in COLOR.
# Subshell body: its variables stay local.
_log() (
	color=$1
	tag=$2
	shift 2
	reset='\033[0m'
	printf '[%b%s%b] %s\n' "$color" "$tag" "$reset" "$*" >&2
)

# info MSG...
# Prints a cyan INFO line to stderr.
info() {
	_log '\033[36m' INFO "$@"
}

# warn MSG...
# Prints a yellow WARN line to stderr.
warn() {
	_log '\033[33m' WARN "$@"
}

# die MSG...
# Prints a red ERROR line to stderr and exits the calling script with status 1.
die() {
	_log '\033[31m' ERROR "$@"
	exit 1 # runs in the caller's shell, so the script stops
}

# is_interactive
# True when stdin and stderr are both a terminal. Prompts and logs use stderr.
is_interactive() {
	[ -t 0 ] && [ -t 2 ]
}

# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------

# _check_var_name NAME LABEL
# Exits with 1 and "invalid LABEL: 'NAME'" unless NAME matches
# [A-Za-z_][A-Za-z0-9_]*. Callers use NAME in eval or a regex.
_check_var_name() {
	case $1 in
		'' | [0-9]* | *[!A-Za-z0-9_]*) die "invalid $2: '$1'" ;;
	esac
}

# ---------------------------------------------------------------------------
# .env access
# ---------------------------------------------------------------------------

# env_has KEY
# True when ENV_FILE has an active assignment of KEY, even an empty one.
# Accepts what Compose accepts: leading spaces, "export KEY=" and spaces
# around "=". Commented lines do not count.
env_has() {
	_check_var_name "$1" 'env key'
	[ -f "$ENV_FILE" ] || return 1
	grep -Eq "^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" "$ENV_FILE"
}

# env_get KEY
# Prints the raw value (everything after "=") of the last active KEY line.
# Quotes and trailing comments are not stripped. Returns 1 when KEY is unset.
env_get() {
	env_has "$1" || return 1
	sed -n -E "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=//p" \
		"$ENV_FILE" | tail -n 1
}

# env_get_clean KEY
# Prints env_get KEY with trailing CR and whitespace removed. Returns 1 when
# KEY is unset.
env_get_clean() {
	_egc_value=$(env_get "$1") || return 1
	_egc_cr=$(printf '\r')
	_egc_tab=$(printf '\t')
	while :; do
		case $_egc_value in
			*"$_egc_cr" | *"$_egc_tab" | *' ')
				_egc_value=${_egc_value%?}
				;;
			*) break ;;
		esac
	done
	printf '%s\n' "$_egc_value"
}

# env_get_value KEY
# Prints env_get_clean KEY with leading whitespace, matching outer quotes, and
# unquoted inline "# ..." comments stripped. Returns 1 when KEY is unset.
env_get_value() {
	_egv_value=$(env_get_clean "$1") || return 1
	_egv_tab=$(printf '\t')
	while :; do
		case $_egv_value in
			"$_egv_tab"* | ' '*) _egv_value=${_egv_value#?} ;;
			*) break ;;
		esac
	done
	case $_egv_value in
		\"*\"*)
			_egv_value=${_egv_value#\"}
			_egv_value=${_egv_value%%\"*}
			;;
		\'*\'*)
			_egv_value=${_egv_value#\'}
			_egv_value=${_egv_value%%\'*}
			;;
		*)
			_egv_value=${_egv_value%%#*}
			while :; do
				case $_egv_value in
					*"$_egv_tab" | *' ') _egv_value=${_egv_value%?} ;;
					*) break ;;
				esac
			done
			;;
	esac
	printf '%s\n' "$_egv_value"
}

# env_commented_has KEY
# True when ENV_FILE has a commented assignment for KEY, for example
# "# KEY=", "#KEY=" or "# export KEY=".
env_commented_has() {
	_check_var_name "$1" 'env key'
	[ -f "$ENV_FILE" ] || return 1
	grep -Eq "^[[:space:]]*#[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=" "$ENV_FILE"
}

# ---------------------------------------------------------------------------
# Randomness
# ---------------------------------------------------------------------------

# random_hex BYTES
# Prints 2 x BYTES hex characters read from /dev/urandom.
# Subshell body: _hex stays local. On error it prints a message and returns 1
# (die only leaves the subshell), so call it as: secret=$(random_hex 32).
random_hex() (
	case $1 in
		'' | 0 | *[!0-9]*) die "random_hex: BYTES must be a positive integer, got '$1'" ;;
	esac
	# -v: without it od folds repeated output lines into a single '*'.
	_hex=$(od -An -v -N"$1" -tx1 /dev/urandom | tr -d ' \n')
	[ "${#_hex}" -eq $(($1 * 2)) ] \
		|| die "random_hex: got ${#_hex} hex characters, expected $(($1 * 2))"
	printf '%s\n' "$_hex"
)

# ---------------------------------------------------------------------------
# Docker
# ---------------------------------------------------------------------------

# docker_mode
# Prints "rootless" or "regular" for the active Docker daemon, or returns 1 if
# the daemon cannot be reached.
docker_mode() {
	_dm_security=$(docker info --format '{{json .SecurityOptions}}' 2>/dev/null) || return 1
	[ -n "$_dm_security" ] || return 1
	case $_dm_security in
		*'"name=rootless"'*) printf 'rootless\n' ;;
		*) printf 'regular\n' ;;
	esac
}

# project_running NAME
# True when any container of Compose project NAME is running.
project_running() {
	[ -n "$(docker ps -q --filter "label=com.docker.compose.project=$1" 2>/dev/null)" ]
}

# volume_exists NAME
# True when the Docker volume NAME exists.
volume_exists() {
	docker volume inspect -- "$1" >/dev/null 2>&1
}

# ---------------------------------------------------------------------------
# Network
# ---------------------------------------------------------------------------

# detect_lan_ip
# Prints the IPv4 address of the default route, or returns 1.
# Rejects empty, loopback (127.*) and unspecified (0.*) addresses.
# Subshell body: _ip and _iface stay local.
detect_lan_ip() (
	if command -v ip >/dev/null 2>&1; then
		# Linux: "1.1.1.1 via 192.168.1.1 dev wlan0 src 192.168.1.23 uid ..."
		_ip=$(ip -4 route get 1.1.1.1 2>/dev/null \
			| sed -n 's/.* src \([0-9.]*\).*/\1/p' | head -n 1)
	else
		# macOS: find the default interface, then ask for its address.
		_iface=$(route -n get default 2>/dev/null \
			| awk '$1 == "interface:" { print $2; exit }')
		_ip=$(ipconfig getifaddr "$_iface" 2>/dev/null)
	fi
	case $_ip in
		'' | 127.* | 0.*) return 1 ;;
	esac
	printf '%s\n' "$_ip"
)

# host_has_ip IP
# True when one of this machine's interfaces has address IP (v4 or v6).
host_has_ip() {
	[ -n "$1" ] || return 1
	if command -v ip >/dev/null 2>&1; then
		# Linux: field 4 is "ADDR/PREFIX".
		ip -o addr show 2>/dev/null | awk '{ sub(/\/.*/, "", $4); print $4 }'
	else
		# macOS: "inet ADDR ..." or "inet6 ADDR%scope ...".
		ifconfig 2>/dev/null \
			| awk '$1 == "inet" || $1 == "inet6" { sub(/%.*/, "", $2); print $2 }'
	fi | grep -Fxq -- "$1"
}
