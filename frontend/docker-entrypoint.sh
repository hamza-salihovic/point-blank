#!/bin/sh
set -eu

cd /app

if [ ! -d node_modules/vite ]; then
	npm ci
fi

npm run build -w @pointblank/shared
npm run dev -w @pointblank/frontend
