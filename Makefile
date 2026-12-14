.PHONY: up down test clean fclean re prepare doctor
.DEFAULT_GOAL := up
# A recipe that fails halfway must not leave a truncated .env behind, which make would then keep.
.DELETE_ON_ERROR:

# Bootstrap a new checkout once. Never rewrite a developer's existing settings.
.env:
	@set -eC; umask 077; \
	secret=$$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n'); \
	test "$${#secret}" -eq 64; \
	JWT_SECRET="$$secret" awk '/^JWT_SECRET=/ { $$0 = "JWT_SECRET=" ENVIRON["JWT_SECRET"] } 1' < .env.example > .env
	@echo "Created .env with a new local JWT secret"

# Pre-create the volume mount points, or the Docker daemon would create them as root.
prepare: .env
	@mkdir -p node_modules backend/node_modules backend/src/generated

# What a bug report needs: versions, whether the configuration renders, and every container's state.
# It runs when something is broken, so a failed check doesn't skip the rest. It still fails at the end.
doctor: .env
	@status=0; \
	docker version --format 'Docker Engine {{.Server.Version}}' || status=1; \
	docker compose version || status=1; \
	sh docker-dev.sh config --quiet || status=1; \
	docker compose ps -a || status=1; \
	exit $$status

# Compose's animated progress can leave the cursor on a service status line.
up: export COMPOSE_ANSI ?= never
# Ask Compose which host port it published, including any local overrides. The proxy has no
# healthcheck, so --wait can return before Caddy listens. Docker already accepts connections on
# the port then and drops them, a TLS error that curl's own --retry never retries (and
# --retry-all-errors needs curl 7.71). So retry every error quietly and print only the last one.
up: prepare
	sh docker-dev.sh up --build -d --wait
	@set -e; address=$$(docker compose port proxy 443); port=$${address##*:}; \
	url=https://localhost; \
	if [ "$$port" != 443 ]; then url="$$url:$$port"; fi; \
	for endpoint in /api/health ""; do \
		tries=1; \
		until curl -skf -o /dev/null --max-time 5 "$$url$$endpoint"; do \
			if [ "$$tries" -ge 15 ]; then curl -sSkf -o /dev/null --max-time 5 "$$url$$endpoint" || exit; break; fi; \
			tries=$$((tries + 1)); \
			sleep 2; \
		done; \
	done; \
	printf '\nReady at %s\n' "$$url"

# Stop the stack. The database and installed packages are kept.
down:
	docker compose down

# Unit and e2e tests in a temporary container, including unpushed changes.
test: prepare
	sh docker-dev.sh test

# Remove what can be rebuilt. The next make up reinstalls the packages. The database and npm's
# download cache (npm_cache) are kept, so that install doesn't download everything again.
# The last two volumes are from before backend and frontend shared one node_modules volume.
clean: down
	project=$$(docker compose config | sed -n 's/^name: //p'); \
	docker volume rm -f $${project}_node_modules $${project}_backend_workspace_node_modules \
		$${project}_backend_node_modules $${project}_frontend_node_modules
	rm -rf shared/dist backend/dist frontend/dist backend/src/generated

# Also delete the database, certificates and images. .env is kept.
fclean: clean
	docker compose down -v --rmi all

# Rebuild from clean, not fclean, so a habitual make re can't wipe the database
re: clean up
