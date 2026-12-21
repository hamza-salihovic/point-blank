#!/bin/sh
# Usage: sh scripts/setup.sh [--auto] (make setup / make setup AUTO=1).
# Creates or completes the repo's .env file. Sources scripts/lib.sh and
# scripts/prompt.sh. Existing non-empty values are never edited. Missing keys
# and empty KEY= placeholders are filled in place, keeping the file layout and
# adding a "# make setup: generated|default|typed" comment above each value.
# Commented placeholders stay commented; setup inserts a new assignment below
# the comment. When changing an existing .env, a mode-600 backup is saved as
# .env.bak.<YYYYMMDDHHMMSS> (or .env.bak.<YYYYMMDDHHMMSS>_<n> on collision);
# .env.* is gitignored. A missing .env is staged from .env.example and only
# installed once setup completes. Optional port overrides and 42 login are only
# written when the user opts in.
# --auto takes recommendations, skips optional 42 login and port overrides, and
# aborts on preflight findings unless FORCE=1. Any abort exits 1 before keys are
# added.
# Preflight checks the fixed pointblank-dev/pointblank-prod projects and the
# shared ft_transcendence_db_data volume.
set -eu

# Resolve the repo root from this script's location so relative paths work from any cwd.
ROOT=$(CDPATH='' cd -P -- "$(dirname -- "$0")/.." && pwd)
cd "$ROOT"
. scripts/lib.sh
. scripts/prompt.sh

# Temporary files go beside ENV_FILE so renaming them over it is atomic.
ENV_DIR=$(dirname -- "$ENV_FILE")
AUTO=0
DOCKER_OK=0
ROOTLESS=0
ENV_EXISTED=0
ENV_CREATED=0
ENV_TARGET=''
TMP_ENV=''
PENDING_FILE=''
TMP_COMMIT=''
BACKUP_FILE=''
ADDED=''
EXISTING=''
SKIPPED=''

# Fixed Compose project names from docker-compose.dev.yml / docker-compose.prod.yml.
PROD_PROJECT=pointblank-prod
DEV_PROJECT=pointblank-dev
DB_VOLUME=ft_transcendence_db_data

cleanup() {
	[ -z "$TMP_ENV" ] || rm -f "$TMP_ENV"
	[ -z "$PENDING_FILE" ] || rm -f "$PENDING_FILE"
	[ -z "$TMP_COMMIT" ] || rm -f "$TMP_COMMIT"
}
trap cleanup 0
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP

usage() {
	die "Usage: sh scripts/setup.sh [--auto] (unknown argument: '$1')"
}

parse_args() {
	while [ "$#" -gt 0 ]; do
		case $1 in
			--auto) AUTO=1 ;;
			*) usage "$1" ;;
		esac
		shift
	done
}

# Probe the daemon once for both preflight and rootless defaults. Setup has to
# work before Docker is reachable, so a failed probe is a warning, not an error.
probe_docker() {
	DOCKER_OK=0
	ROOTLESS=0
	if _pd_mode=$(docker_mode); then
		DOCKER_OK=1
		if [ "$_pd_mode" = rootless ]; then ROOTLESS=1; fi
	fi
}

preflight() {
	if [ "$DOCKER_OK" -eq 0 ]; then
		warn "Docker is not reachable: skipping checks for running containers and existing database volumes"
		warn "Port override defaults assume regular Docker (80/443); leave ports unset to auto-detect at runtime"
		return 0
	fi

	_pf_found=''
	for _pf_proj in "$PROD_PROJECT" "$DEV_PROJECT"; do
		if project_running "$_pf_proj"; then
			_pf_found="${_pf_found}  - containers of project $_pf_proj are running
"
		fi
	done
	if volume_exists "$DB_VOLUME"; then
		_pf_found="${_pf_found}  - existing database volume $DB_VOLUME
"
	fi
	[ -n "$_pf_found" ] || return 0

	_pf_msg="Existing Point Blank state was found:
${_pf_found}Why this matters:
  - Running containers keep their old values until the next make recreates them.
  - New database credentials do not apply to an existing database volume: Postgres
    uses the credentials from when the volume was first initialized.
  - A new JWT_SECRET logs everyone out."

	if [ "$AUTO" -eq 1 ]; then
		printf '%s\n' "$_pf_msg" >&2
		if [ "${FORCE:-}" = 1 ]; then
			warn "FORCE=1: continuing despite the existing state"
			return 0
		fi
		die "Aborting: existing state found. Re-run with FORCE=1 (make setup AUTO=1 FORCE=1) to continue"
	fi
	ask_continue "$_pf_msg" || die "Aborted: nothing was written"
}

ensure_env_file() {
	if [ -L "$ENV_FILE" ]; then
		die "$ENV_FILE is a symlink; replace it with a regular file"
	fi
	if [ -e "$ENV_FILE" ]; then
		[ -f "$ENV_FILE" ] || die "$ENV_FILE is not a regular file"
		ENV_EXISTED=1
		chmod 600 "$ENV_FILE" || die "Could not set permissions on $ENV_FILE"
		return 0
	fi
	[ -f .env.example ] || die "Cannot create $ENV_FILE: .env.example is missing"
	ENV_TARGET=$ENV_FILE
	TMP_ENV=$(mktemp "$ENV_DIR/.env.XXXXXX") || die "Could not create a temporary env file in $ENV_DIR"
	cp .env.example "$TMP_ENV" || die "Could not create $ENV_FILE from .env.example"
	chmod 600 "$TMP_ENV" || die "Could not set permissions on $TMP_ENV"
	ENV_FILE=$TMP_ENV
	ENV_CREATED=1
}

finalize_env_file() {
	[ "$ENV_CREATED" -eq 1 ] || return 0
	mv "$ENV_FILE" "$ENV_TARGET" || die "Could not create $ENV_TARGET"
	ENV_FILE=$ENV_TARGET
	TMP_ENV=''
	ENV_CREATED=0
}

validate_error() {
	warn "Invalid $_val_key: $1"
	return 1
}

_validate_chars() {
	case $1 in
		*'
'*) return 1 ;;
	esac
	case $1 in
		*\#* | *\$* | *\"* | *\'* | *\\*) return 1 ;;
	esac
	printf '%s' "$1" | LC_ALL=C grep -Eq '^[!-~]+$'
}

_port_in_range() {
	case $1 in
		'' | 0* | *[!0-9]*) return 1 ;;
	esac
	# Check length first: huge integers make [ -le ] fail with "Illegal number".
	[ "${#1}" -le 5 ] || return 1
	[ "$1" -le 65535 ]
}

_validate_port() {
	if ! _port_in_range "$1"; then
		validate_error "must be a whole number from 1 to 65535"
		return 1
	fi
	return 0
}

_validate_origin() {
	case $1 in
		https://*) _vo_rest=${1#https://} ;;
		*) validate_error "must start with https://"; return 1 ;;
	esac
	case $_vo_rest in
		'' | *'/'* | *'?'* | *'@'*)
			validate_error "must be https://host[:port] with no path, query or credentials"
			return 1
			;;
	esac
	if ! printf '%s' "$1" | LC_ALL=C grep -Eq \
		'^https://(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)(:[0-9]+)?$'; then
		validate_error "must be https://host[:port] using only hostname characters or a bracketed IPv6 address"
		return 1
	fi
	_vo_port=$(printf '%s\n' "$_vo_rest" | sed -n 's/^.*:\([0-9][0-9]*\)$/\1/p')
	if [ -n "$_vo_port" ] && ! _port_in_range "$_vo_port"; then
		validate_error "port must be a whole number from 1 to 65535"
		return 1
	fi
	return 0
}

# validate KIND KEY VALUE
# Returns 0 when VALUE is acceptable for KEY, else prints why to stderr and
# returns 1. Never prints the candidate value (it may be a secret).
validate() {
	_val_key=$2
	_val_value=$3

	if ! _validate_chars "$_val_value"; then
		validate_error "use printable ASCII without spaces, #, \$, quotes or backslash"
		return 1
	fi

	case $_val_key in
		POSTGRES_USER | POSTGRES_DB)
			if ! printf '%s' "$_val_value" | LC_ALL=C grep -Eq '^[a-z_][a-z0-9_]*$'; then
				validate_error "must start with a lowercase letter or _, then lowercase letters, digits or _"
				return 1
			fi
			if [ "$_val_key" = POSTGRES_DB ] && [ "${#_val_value}" -gt 58 ]; then
				validate_error "must be at most 58 characters (the e2e tests append _test)"
				return 1
			fi
			;;
		POSTGRES_PASSWORD | SEED_USER_PASSWORD)
			if ! printf '%s' "$_val_value" | LC_ALL=C grep -Eq '^[A-Za-z0-9._~-]{16,}$'; then
				validate_error "must be at least 16 characters using letters, digits, . _ ~ -"
				return 1
			fi
			;;
		JWT_SECRET)
			if [ "${#_val_value}" -lt 32 ]; then
				validate_error "must be at least 32 characters"
				return 1
			fi
			;;
		HTTPS_PORT | HTTP_PORT)
			_validate_port "$_val_value" || return 1
			if [ "${ROOTLESS:-0}" -eq 1 ] && [ "$_val_value" -lt 1024 ]; then
				warn "$_val_key: rootless Docker cannot bind ports below 1024; use 1024-65535"
			fi
			;;
		FORTY_TWO_ORIGIN)
			_validate_origin "$_val_value" || return 1
			;;
		FORTY_TWO_CLIENT_ID | FORTY_TWO_SECRET)
			;;
		*)
			validate_error "unknown setup key"
			return 1
			;;
	esac
	return 0
}

recommend_POSTGRES_USER() {
	printf 'pointblank\n'
}

recommend_POSTGRES_DB() {
	printf 'pointblank\n'
}

# Secret recommendations are used by --auto; interactive secrets are generated
# by ask_value (random_hex 32, see prompt.sh).
recommend_POSTGRES_PASSWORD() {
	random_hex 32
}

recommend_JWT_SECRET() {
	random_hex 32
}

recommend_SEED_USER_PASSWORD() {
	random_hex 12
}

recommend_HTTPS_PORT() {
	if [ "$ROOTLESS" -eq 1 ]; then printf '8443\n'; else printf '443\n'; fi
}

recommend_HTTP_PORT() {
	if [ "$ROOTLESS" -eq 1 ]; then printf '8080\n'; else printf '80\n'; fi
}

recommend_FORTY_TWO_CLIENT_ID() {
	:
}

_forty_two_port() {
	_f2p_port=$(current_value HTTPS_PORT) || _f2p_port=''
	[ -n "$_f2p_port" ] || _f2p_port=$(recommend_HTTPS_PORT)
	printf '%s\n' "$_f2p_port"
}

_origin_url() {
	_ou_host=$1
	_ou_port=$2
	case $_ou_host in
		\[*) ;;
		*:*) _ou_host="[$_ou_host]" ;;
	esac
	if [ "$_ou_port" = 443 ]; then
		printf 'https://%s\n' "$_ou_host"
	else
		printf 'https://%s:%s\n' "$_ou_host" "$_ou_port"
	fi
}

recommend_FORTY_TWO_ORIGIN() {
	_r42_port=$(_forty_two_port)
	_origin_url localhost "$_r42_port"
}

recommend_FORTY_TWO_SECRET() {
	:
}

# Reads a pending value from this run, else the active .env value.
current_value() {
	_cv_key=$1
	if pending_has "$_cv_key"; then
		pending_value "$_cv_key"
		return 0
	fi
	_cv_value=$(_clean_env_value "$_cv_key")
	[ -n "$_cv_value" ] || return 1
	printf '%s\n' "$_cv_value"
}

# Prints the active .env value the way Compose reads it.
_clean_env_value() {
	env_get_value "$1" 2>/dev/null || return 0
}

# True when KEY has an active assignment with a non-empty value. Active empty
# placeholders (KEY=) count as missing so setup fills them.
env_filled() {
	_ef_key=$1
	env_has "$_ef_key" || return 1
	[ -n "$(_clean_env_value "$_ef_key")" ]
}

ensure_pending_file() {
	if [ -z "$PENDING_FILE" ]; then
		PENDING_FILE=$(mktemp "$ENV_DIR/.setup-edits.XXXXXX") || die "Could not create a temporary file in $ENV_DIR"
		chmod 600 "$PENDING_FILE" || die "Could not set permissions on temporary file"
	fi
}

# pending_set KEY VALUE SOURCE PLACEMENT
# Records a value to write later. PLACEMENT is active, below-comment or append.
# Values are validated to contain no tabs or newlines.
pending_set() {
	_ps_key=$1
	_ps_value=$2
	_ps_source=$3
	_ps_placement=$4
	_check_var_name "$_ps_key" 'pending key'
	ensure_pending_file
	printf '%s\t%s\t%s\t%s\n' "$_ps_key" "$_ps_value" "$_ps_source" "$_ps_placement" >> "$PENDING_FILE"
	ADDED="$ADDED $_ps_key"
}

pending_has() {
	_pf_key=$1
	[ -n "$PENDING_FILE" ] && [ -f "$PENDING_FILE" ] || return 1
	awk -F '\t' -v k="$_pf_key" '$1 == k { found = 1; exit } END { exit !found }' "$PENDING_FILE"
}

_pending_field() {
	_pf_key=$1
	_pf_num=$2
	[ -n "$PENDING_FILE" ] && [ -f "$PENDING_FILE" ] || return 1
	awk -F '\t' -v k="$_pf_key" -v n="$_pf_num" \
		'$1 == k { v = $n; found = 1 } END { if (found) { print v; exit 0 } exit 1 }' \
		"$PENDING_FILE"
}

pending_value() {
	_pending_field "$1" 2
}

pending_empty() {
	[ -z "$PENDING_FILE" ] || [ ! -s "$PENDING_FILE" ]
}

# _confirm_or_abort QUESTION
# Prints "QUESTION [y/N] " to stderr and reads an answer. Exits via die on EOF;
# returns 0 for y/yes (any case) and 1 otherwise.
_confirm_or_abort() {
	printf '%s [y/N] ' "$1" >&2
	_coa_answer=''
	if ! read_line _coa_answer; then
		warn "aborted"
		die "Setup aborted before adding any keys to ${ENV_TARGET:-$ENV_FILE}"
	fi
	case $_coa_answer in
		[yY] | [yY][eE][sS]) return 0 ;;
		*) return 1 ;;
	esac
}

# choose_placement KEY
# Sets PLACEMENT for a missing or empty KEY: active when an active assignment
# exists, below-comment when a commented one exists, else append.
choose_placement() {
	_cp_key=$1
	if env_has "$_cp_key"; then
		PLACEMENT=active
	elif env_commented_has "$_cp_key"; then
		PLACEMENT=below-comment
	else
		PLACEMENT=append
	fi
}

# Prompts for or (in AUTO) takes the recommendation for a key known to be missing.
collect_missing_key() {
	_cm_key=$1
	_cm_kind=$2
	_cm_desc=$3
	_cm_placement=$4
	_cm_note=${5:-}
	if ! _cm_rec=$(recommend_"$_cm_key"); then
		_cm_rec=''
	fi

	if [ "$AUTO" -eq 1 ]; then
		if [ -z "$_cm_rec" ]; then
			warn "$_cm_key has no recommended value; it was skipped"
			SKIPPED="$SKIPPED $_cm_key"
			return 0
		fi
		validate "$_cm_kind" "$_cm_key" "$_cm_rec" \
			|| die "The recommended value for $_cm_key is invalid"
		_cm_source=default
		if [ "$_cm_kind" = secret ]; then
			_cm_source=generated
		fi
		pending_set "$_cm_key" "$_cm_rec" "$_cm_source" "$_cm_placement"
		return 0
	fi

	if ask_value "$_cm_key" "$_cm_desc" "$_cm_rec" "$_cm_kind" "$_cm_note"; then
		pending_set "$_cm_key" "$VALUE" "$VALUE_SOURCE" "$_cm_placement"
		return 0
	fi
	die "Setup aborted before adding any keys to ${ENV_TARGET:-$ENV_FILE}"
}

# setup_var KEY KIND DESCRIPTION [NOTE]
# Missing values are prompted after their group opts in; commented placeholders
# are left commented and the new assignment is inserted below them.
setup_var() {
	_sv_key=$1
	_sv_kind=$2
	_sv_desc=$3
	_sv_note=${4:-}
	if env_filled "$_sv_key"; then
		EXISTING="$EXISTING $_sv_key"
		return 0
	fi
	choose_placement "$_sv_key"
	_sv_placement=$PLACEMENT
	collect_missing_key "$_sv_key" "$_sv_kind" "$_sv_desc" "$_sv_placement" "$_sv_note"
}

group_header() {
	[ "$AUTO" -eq 1 ] || printf '\n%s\n' "$1" >&2
}

# Ask once whether to write explicit port overrides. Leaving them out lets
# docker-dev.sh choose the current daemon's defaults (80/443 or 8080/8443).
setup_ports_group() {
	_sp_answer=''
	_sp_http_existing=0
	_sp_https_existing=0
	if env_filled HTTP_PORT; then
		EXISTING="$EXISTING HTTP_PORT"
		_sp_http_existing=1
	fi
	if env_filled HTTPS_PORT; then
		EXISTING="$EXISTING HTTPS_PORT"
		_sp_https_existing=1
	fi
	if [ "$_sp_http_existing" -eq 1 ] && [ "$_sp_https_existing" -eq 1 ]; then
		return 0
	fi

	if [ "$AUTO" -eq 1 ]; then
		[ "$_sp_http_existing" -eq 1 ] || SKIPPED="$SKIPPED HTTP_PORT"
		[ "$_sp_https_existing" -eq 1 ] || SKIPPED="$SKIPPED HTTPS_PORT"
		return 0
	fi

	if ! _confirm_or_abort "Customize published ports?"; then
		[ "$_sp_http_existing" -eq 1 ] || SKIPPED="$SKIPPED HTTP_PORT"
		[ "$_sp_https_existing" -eq 1 ] || SKIPPED="$SKIPPED HTTPS_PORT"
		return 0
	fi
	if [ "$_sp_http_existing" -eq 0 ]; then
		setup_var HTTP_PORT text "published HTTP port (leave unset for the daemon default)"
	fi
	if [ "$_sp_https_existing" -eq 0 ]; then
		setup_var HTTPS_PORT text "published HTTPS port (leave unset for the daemon default)"
	fi
}

# The 42 keys are one opt-in: on yes every missing key is offered, on no none is
# written. Existing partial settings are preserved and completed only after
# confirmation; AUTO never opts in on its own.
setup_42_group() {
	_g42_present=0
	_g42_missing=''
	for _g42_key in FORTY_TWO_ORIGIN FORTY_TWO_CLIENT_ID FORTY_TWO_SECRET; do
		if env_filled "$_g42_key"; then
			EXISTING="$EXISTING $_g42_key"
			_g42_present=$((_g42_present + 1))
		else
			_g42_missing="$_g42_missing $_g42_key"
		fi
	done

	if [ "$_g42_present" -eq 3 ]; then
		return 0
	fi

	if [ "$_g42_present" -gt 0 ]; then
		warn "42 login is partially configured (missing:${_g42_missing}); 42 login stays disabled until all three keys are set"
		_g42_question="Complete 42 login setup?"
	else
		_g42_question="Set up 42 login?"
	fi

	if [ "$AUTO" -eq 1 ] || ! _confirm_or_abort "$_g42_question"; then
		SKIPPED="$SKIPPED$_g42_missing"
		return 0
	fi

	for _g42_key in $_g42_missing; do
		case $_g42_key in
			FORTY_TWO_ORIGIN)
				_g42_port=$(_forty_two_port)
				_g42_local=$(_origin_url localhost "$_g42_port")
				_g42_public_host=$(current_value PUBLIC_HOST) || _g42_public_host=''
				case $_g42_public_host in
					'' | localhost)
						_g42_public_host=$(detect_lan_ip 2>/dev/null || true)
						;;
				esac
				if [ -n "$_g42_public_host" ]; then
					_g42_public=$(_origin_url "$_g42_public_host" "$_g42_port")
					_g42_note="# LAN/public URL: $_g42_public (Enter keeps $_g42_local)"
				else
					_g42_note="# For public/LAN access, replace localhost with your host IP (Enter keeps $_g42_local)"
				fi
				setup_var FORTY_TWO_ORIGIN text "42 OAuth redirect origin (https://host[:port], no path or trailing slash)" "$_g42_note"
				;;
			FORTY_TWO_CLIENT_ID)
				setup_var FORTY_TWO_CLIENT_ID text "42 application UID (public)"
				;;
			FORTY_TWO_SECRET)
				setup_var FORTY_TWO_SECRET provided-secret "42 application secret (hidden; keep .env private)"
				;;
		esac
	done
}

collect() {
	group_header "Database"
	setup_var POSTGRES_USER text "database user name"
	setup_var POSTGRES_DB text "database name"
	setup_var POSTGRES_PASSWORD secret "database password"

	group_header "Login"
	setup_var JWT_SECRET secret "JWT signing secret"
	setup_var SEED_USER_PASSWORD secret "demo account password (dev only)"

	group_header "Ports"
	setup_ports_group

	group_header "42 login (optional)"
	setup_42_group
}

apply_edits() {
	pending_empty && return 0
	TMP_COMMIT=$(mktemp "$ENV_DIR/.env.XXXXXX") || die "Could not create a temporary file in $ENV_DIR"
	chmod 600 "$TMP_COMMIT" || die "Could not set permissions on temporary file"
	_ae_had_nl=1
	if [ -s "$ENV_FILE" ] && [ -n "$(tail -c 1 "$ENV_FILE")" ]; then
		_ae_had_nl=0
	fi
	awk -v had_nl="$_ae_had_nl" '
		BEGIN { FS = "\t" }

		function active_prefix(s, k,   re) {
			re = "^[[:space:]]*(export[[:space:]]+)?" k "[[:space:]]*="
			if (match(s, re)) return substr(s, 1, RLENGTH)
			return k "="
		}

		FILENAME == ARGV[1] {
			val[$1] = $2
			src[$1] = $3
			place[$1] = $4
			order[++nkeys] = $1
			next
		}

		{
			raw = $0
			cr = ""
			if (substr(raw, length(raw), 1) == "\r") {
				cr = "\r"
				line = substr(raw, 1, length(raw) - 1)
				saw_cr = 1
			} else {
				line = raw
			}
			nlines++
			lines[nlines] = line
			crs[nlines] = cr

			if (line ~ /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/) {
				tmp = line
				sub(/^[[:space:]]*/, "", tmp)
				sub(/^export[[:space:]]+/, "", tmp)
				if (match(tmp, /^[A-Za-z_][A-Za-z0-9_]*/)) {
					k = substr(tmp, 1, RLENGTH)
					if (k in val) {
						active_count[k]++
						last_active[k] = nlines
					}
				}
			}
			if (line ~ /^[[:space:]]*#[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/) {
				tmp = line
				sub(/^[[:space:]]*#[[:space:]]*/, "", tmp)
				sub(/^export[[:space:]]+/, "", tmp)
				if (match(tmp, /^[A-Za-z_][A-Za-z0-9_]*/)) {
					k = substr(tmp, 1, RLENGTH)
					if (k in val) last_commented[k] = nlines
				}
			}
		}

		END {
			for (i = 1; i <= nkeys; i++) {
				k = order[i]
				p = place[k]
				t = 0
				act = ""
				if (p == "active") {
					if (last_active[k] != "") {
						t = last_active[k]
						act = "update"
					}
				} else if (p == "below-comment") {
					if (last_commented[k] != "") {
						insert_after[last_commented[k]] = insert_after[last_commented[k]] " " k
					} else if (last_active[k] != "") {
						t = last_active[k]
						act = "update"
					}
				}
				if (t > 0) {
					target_line[k] = t
					action[t] = act
					target_key[t] = k
					if (active_count[k] > 1 && act == "update") {
						printf "[WARN] %s has duplicate active assignments; updating only the last line\n", k > "/dev/stderr"
					}
				} else if (!(p == "below-comment" && last_commented[k] != "")) {
					append_list[++nappend] = k
				}
			}

			for (i = 1; i <= nkeys; i++) {
				k = order[i]
				t = 0
				if (k in target_line) t = target_line[k]
				if (t > 1 && lines[t - 1] ~ /^[[:space:]]*#[[:space:]]*make setup: (generated|default|typed)[[:space:]]*$/) {
					skip_line[t - 1] = 1
				}
			}

			out_n = 0
			for (i = 1; i <= nlines; i++) {
				line_cr = crs[i]
				if (line_cr == "" && saw_cr && i == nlines && ((i in insert_after) || nappend > 0)) {
					line_cr = "\r"
				}
				ins_cr = (crs[i] != "" ? crs[i] : (saw_cr ? "\r" : ""))
				if (!(i in skip_line)) {
					if (i in action) {
						k = target_key[i]
						out[++out_n] = "# make setup: " src[k] ins_cr
						out[++out_n] = active_prefix(lines[i], k) val[k] line_cr
					} else {
						out[++out_n] = lines[i] line_cr
					}
				}
				if (i in insert_after) {
					cnt = split(insert_after[i], arr, " ")
					for (j = 1; j <= cnt; j++) {
						k = arr[j]
						if (k == "") continue
						out[++out_n] = "# make setup: " src[k] ins_cr
						out[++out_n] = k "=" val[k] ins_cr
					}
				}
			}

			append_cr = (saw_cr ? "\r" : "")
			for (i = 1; i <= nappend; i++) {
				k = append_list[i]
				out[++out_n] = "# make setup: " src[k] append_cr
				out[++out_n] = k "=" val[k] append_cr
			}

			for (i = 1; i <= out_n; i++) {
				if (i < out_n) {
					printf "%s\n", out[i]
				} else if (had_nl == 0 && nappend == 0 && !(nlines in insert_after)) {
					printf "%s", out[i]
				} else {
					printf "%s\n", out[i]
				}
			}
		}
	' "$PENDING_FILE" "$ENV_FILE" > "$TMP_COMMIT" || die "Could not update $ENV_FILE"
	chmod 600 "$TMP_COMMIT" || die "Could not set permissions on temporary file"
	if [ "$ENV_EXISTED" -eq 1 ]; then
		_ae_stamp=$(date '+%Y%m%d%H%M%S')
		BACKUP_FILE="${ENV_FILE}.bak.${_ae_stamp}"
		_ae_n=1
		while [ -e "$BACKUP_FILE" ]; do
			BACKUP_FILE="${ENV_FILE}.bak.${_ae_stamp}_${_ae_n}"
			_ae_n=$((_ae_n + 1))
		done
		cp "$ENV_FILE" "$BACKUP_FILE" || die "Could not back up $ENV_FILE to $BACKUP_FILE"
		chmod 600 "$BACKUP_FILE" || die "Could not set permissions on $BACKUP_FILE"
	fi
	mv "$TMP_COMMIT" "$ENV_FILE" || die "Could not replace $ENV_FILE"
	TMP_COMMIT=''
}

summary() {
	printf '\n' >&2
	if [ -n "$ADDED" ]; then
		info "Keys written to $ENV_FILE:"
		for _sum_key in $ADDED; do printf '  %s\n' "$_sum_key" >&2; done
	else
		info "No keys were changed in $ENV_FILE"
	fi
	if [ -n "$EXISTING" ]; then
		info "Keys already set in $ENV_FILE:"
		for _sum_key in $EXISTING; do printf '  %s\n' "$_sum_key" >&2; done
	fi
	if [ -n "$SKIPPED" ]; then
		info "Keys not set (optional):"
		for _sum_key in $SKIPPED; do printf '  %s\n' "$_sum_key" >&2; done
	fi
	if [ -n "$BACKUP_FILE" ]; then
		info "Previous .env saved as $BACKUP_FILE"
	fi
	case " $ADDED $EXISTING " in
		*" SEED_USER_PASSWORD "*)
			info "Demo accounts use SEED_USER_PASSWORD from $ENV_FILE."
			;;
	esac
	info "Next: \`make dev\` (or just \`make\`), or \`make prod\`."
	info "Each computer shows a certificate warning on first visit: accept it."
}

_all_required_filled() {
	for _arf_key in $ENV_KEY_REGISTRY; do
		env_filled "$_arf_key" || return 1
	done
	return 0
}

main() {
	parse_args "$@"
	if [ "$AUTO" -ne 1 ] && ! is_interactive; then
		die "No terminal: use make setup AUTO=1"
	fi
	probe_docker
	ensure_env_file
	_preflight_done=0
	if ! _all_required_filled; then
		preflight
		_preflight_done=1
	fi
	collect
	if [ "$_preflight_done" -eq 0 ] && ! pending_empty; then
		preflight
	fi
	apply_edits
	finalize_env_file
	summary
}

umask 077
main "$@"
