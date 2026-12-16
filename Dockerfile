FROM node:22-bookworm-slim

# The slim image leaves out tools the dev stack needs: OpenSSL for Prisma's migration
# engine, and ps (procps), which nest start --watch uses to stop the old app before a restart,
# and Pillow for the isolated avatar decoder.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends openssl procps python3-pil \
	&& rm -rf /var/lib/apt/lists/*

# A new container has no record of npm's last update check, so every npm command would ask the
# registry for a newer npm and print a notice
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

# Run as the host user (docker-dev.sh passes its IDs), so what the containers write into the
# bind mount (shared/dist, backend/src/generated, new migrations) isn't owned by root on a
# Linux host. A new named volume takes the owner of its mount point here, so these folders
# give the node_modules, npm cache and avatar volumes the same owner.
ARG HOST_UID=1000
ARG HOST_GID=1000
# The base image already knows root and node. Give other UIDs a name for os.userInfo().
RUN set -e; \
	getent group "$HOST_GID" >/dev/null || groupadd -g "$HOST_GID" dev; \
	getent passwd "$HOST_UID" >/dev/null || useradd -l -M -u "$HOST_UID" -g "$HOST_GID" \
		-K UID_MIN=1 -K UID_MAX="$HOST_UID" -d /home/dev -s /bin/sh dev; \
	install -d -o "$HOST_UID" -g "$HOST_GID" /app /home/dev /npm-cache /avatars \
		/app/node_modules /app/backend/node_modules /app/backend/src/generated
ENV HOME=/home/dev NPM_CONFIG_CACHE=/npm-cache
USER $HOST_UID:$HOST_GID

# No dependencies in the image: the backend entrypoint installs them into the node_modules
# volume on the first start, so they exist once instead of in the image and in the volume
WORKDIR /app

EXPOSE 3000 5173
