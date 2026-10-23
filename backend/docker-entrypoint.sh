#!/bin/sh
set -eu

cd /app

if [ ! -d node_modules/@nestjs/core ]; then
	npm ci
fi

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
npm run start:dev -w @pointblank/backend
