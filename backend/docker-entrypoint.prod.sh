#!/bin/sh
set -eu

cd /app/backend
export PATH=/app/node_modules/.bin:$PATH

attempt=0
until prisma migrate deploy; do
	attempt=$((attempt + 1))
	if [ "$attempt" -ge 10 ]; then
		echo "prisma migrate deploy failed after ${attempt} attempts" >&2
		exit 1
	fi
	sleep 2
done

exec node dist/main.js
