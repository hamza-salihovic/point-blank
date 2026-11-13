#!/bin/sh
set -eu

cd /app

sh docker-install-deps.sh

npm run build -w @pointblank/shared
npm run prisma:generate -w @pointblank/backend

attempt=0
until npm run prisma:deploy -w @pointblank/backend; do
	attempt=$((attempt + 1))
	if [ "$attempt" -ge 10 ]; then
		echo "prisma migrate deploy failed after ${attempt} attempts" >&2
		exit 1
	fi
	sleep 2
done

npm run prisma:seed -w @pointblank/backend
# exec so npm replaces sh and receives SIGTERM: Nest then runs its shutdown hooks
exec npm run start:dev -w @pointblank/backend
