#!/bin/sh
# Usage: sh scripts/test.sh COMPOSE...
# Runs the unit and e2e suites in a one-shot backend container. COMPOSE... is
# the Compose command to use, for example: sh scripts/docker-dev.sh dev.
set -eu

if [ "$#" -eq 0 ]; then
	printf 'Usage: %s COMPOSE...\n' "$0" >&2
	exit 2
fi

_root=$(
	CDPATH=''
	cd -P -- "$(dirname -- "$0")/.." && pwd
) || exit 1
cd "$_root" || exit 1

# Build the dev image, start only the database, then run the suites in a
# one-shot container.
"$@" build backend
"$@" up -d --wait db
"$@" run --rm --no-deps \
	backend sh -ec '
		npm run build -w @pointblank/shared
		npm run prisma:generate -w @pointblank/backend
		npm test
		npm run test:e2e
	'
