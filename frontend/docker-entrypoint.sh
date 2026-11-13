#!/bin/sh
set -eu

cd /app

# The backend installs into the shared node_modules volume (docker-install-deps.sh). Wait for
# it instead of installing here: two npm ci runs in one volume would break it. Both containers
# start together, so this covers the whole install: as long as the backend's start_period.
attempt=0
until cmp -s package-lock.json node_modules/.installed-package-lock.json; do
	attempt=$((attempt + 1))
	if [ "$attempt" -ge 600 ]; then
		echo "node_modules does not match package-lock.json; restart the stack (make down, make up) so the backend installs it" >&2
		exit 1
	fi
	sleep 1
done

# exec so npm replaces sh and receives SIGTERM
exec npm run dev -w @pointblank/frontend
