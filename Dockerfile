FROM node:22-bookworm-slim

# The slim image leaves out two things the dev stack needs: OpenSSL for Prisma's migration
# engine, and ps (procps), which nest start --watch uses to stop the old app before a restart
RUN apt-get update \
	&& apt-get install -y --no-install-recommends openssl procps \
	&& rm -rf /var/lib/apt/lists/*

# A new container has no record of npm's last update check, so every npm command would ask the
# registry for a newer npm and print a notice
ENV NPM_CONFIG_UPDATE_NOTIFIER=false

# No dependencies in the image: the backend entrypoint installs them into the node_modules
# volume on the first start, so they exist once instead of in the image and in the volume
WORKDIR /app

EXPOSE 3000 5173
