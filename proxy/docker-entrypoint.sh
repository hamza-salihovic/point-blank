#!/bin/sh
set -eu

# Caddy compresses IPv6 certificate names but uses default_sni as written.
PUBLIC_HOST=${PUBLIC_HOST:-localhost}
case "$PUBLIC_HOST" in
	*[!a-zA-Z0-9.:-]*)
		echo "PUBLIC_HOST must be a bare hostname or IP address" >&2
		exit 1
		;;
	*:*)
		address=$(getent ahostsv6 "$PUBLIC_HOST" | awk 'NR == 1 { print $1 }')
		if [ -z "$address" ]; then
			echo "PUBLIC_HOST must be a bare hostname or IP address" >&2
			exit 1
		fi
		export PUBLIC_HOST="$address"
		export PUBLIC_URL_HOST="[$address]"
		;;
	*) export PUBLIC_URL_HOST="$PUBLIC_HOST" ;;
esac

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
