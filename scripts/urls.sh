#!/bin/sh
# Usage: sh scripts/urls.sh MODE COMPOSE...
# Prints the site URLs after startup. MODE is prod or dev; COMPOSE... is the
# Compose command for the running stack. Warnings only: always exits 0.
_root=$(
	CDPATH=''
	cd -P -- "$(dirname -- "$0")/.." 2>/dev/null && pwd
) || {
	printf 'WARN: could not locate the repository root\n' >&2
	exit 0
}
cd "$_root" 2>/dev/null || true
. scripts/lib.sh

if [ "$#" -lt 2 ]; then
	warn "usage: $0 MODE COMPOSE..."
	exit 0
fi

_mode=$1
shift

case $_mode in
	prod | dev) ;;
	*)
		warn "unknown mode '$_mode' (expected prod or dev)"
		exit 0
		;;
esac

# Port 443 is the implicit HTTPS port and gets no suffix.
_port_out=$("$@" port proxy 443 2>/dev/null) || _port_out=''
_port_out=$(printf '%s' "$_port_out" | tr -d '\r')
case $_port_out in
	'')
		warn "could not read the published HTTPS port; assuming 443"
		_port=443
		;;
	*:*) _port=${_port_out##*:} ;;
	*) _port=$_port_out ;;
esac
case $_port in
	'' | *[!0-9]*)
		warn "could not parse the published HTTPS port; assuming 443"
		_port=443
		;;
esac
_suffix=''
[ "$_port" = 443 ] || _suffix=":$_port"
printf 'Local:   https://localhost%s\n' "$_suffix"

# Reads the host the running proxy actually uses, not a re-parse of .env.
_print_network() {
	_host=$("$@" exec -T proxy printenv PUBLIC_HOST 2>/dev/null) || _host=''
	_host=$(printf '%s' "$_host" | tr -d '\r')
	if [ -z "$_host" ]; then
		warn "could not read PUBLIC_HOST from the running proxy"
		return 0
	fi
	case $_host in
		localhost) return 0 ;;
	esac

	_shown=$_host
	case $_host in
		\[*\]) ;;
		*:*) _shown="[$_host]" ;;
	esac
	printf 'Network: https://%s%s\n' "$_shown" "$_suffix"

	# Only bare IPs can be compared with this computer's interfaces.
	case $_host in
		*:*) _is_ip=1 ;;
		*[!0-9.]*) _is_ip=0 ;;
		*.*) _is_ip=1 ;;
		*) _is_ip=0 ;;
	esac
	if [ "$_is_ip" -eq 1 ] && ! host_has_ip "$_host"; then
		_lan=$(detect_lan_ip 2>/dev/null) || _lan=''
		[ -n "$_lan" ] || _lan='no detected LAN IP'
		warn "PUBLIC_HOST is $_host, but this computer has $_lan. Edit .env or delete the line."
	fi
}

_print_network "$@"
if [ "$_mode" = dev ]; then
	printf 'Dev mode listens on 127.0.0.1 only\n'
fi
exit 0
