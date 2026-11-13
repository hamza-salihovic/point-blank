FROM node:22-bookworm-slim

# The slim image leaves out two things the dev stack needs: OpenSSL for Prisma's migration
# engine, and ps (procps), which nest start --watch uses to stop the old app before a restart
RUN apt-get update \
	&& apt-get install -y --no-install-recommends openssl procps \
	&& rm -rf /var/lib/apt/lists/*

# A new container has no record of npm's last update check, so every npm command would ask the
# registry for a newer npm and print a notice
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

# Run as the host user (the Makefile passes its ids), so what the containers write into the
# bind mount (shared/dist, backend/src/generated, new migrations) isn't owned by root on a
# Linux host. A new named volume takes the owner of its mount point here, so these folders
# give the node_modules and npm cache volumes the same owner.
ARG HOST_UID=1000
ARG HOST_GID=1000
RUN mkdir -p /app/node_modules /app/backend/node_modules /npm-cache /home/dev \
	&& chown "$HOST_UID:$HOST_GID" /app /app/node_modules /app/backend/node_modules /npm-cache /home/dev
ENV HOME=/home/dev NPM_CONFIG_CACHE=/npm-cache
USER $HOST_UID:$HOST_GID

# No dependencies in the image: the backend entrypoint installs them into the node_modules
# volume on the first start, so they exist once instead of in the image and in the volume
WORKDIR /app

EXPOSE 3000 5173
