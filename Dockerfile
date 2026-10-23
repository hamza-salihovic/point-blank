FROM node:22-bookworm

WORKDIR /app

COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
COPY shared/package.json shared/package.json

RUN npm ci

COPY . .

ENV DATABASE_URL=postgresql://pointblank:pointblank@db:5432/pointblank

RUN npm run build -w @pointblank/shared \
	&& npm run prisma:generate -w @pointblank/backend

EXPOSE 3000 5173
