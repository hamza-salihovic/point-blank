.PHONY: up lan down test clean fclean re prepare doctor check-42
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

check-42:
	@sh check-42.sh --live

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
up lan: export COMPOSE_ANSI ?= never
# Probe both upstreams on the published port after Caddy's healthcheck passes.
# Retry quietly, then show the final error with recent logs from the proxy, backend and installer.
up lan: prepare
	@set -e; \
	if [ "$@" = lan ]; then \
		PUBLIC_HOST=$$(sh docker-dev.sh lan-ip); export PUBLIC_HOST; \
		printf 'Detected LAN IP: %s\n' "$$PUBLIC_HOST"; \
	fi; \
	trap 'docker compose logs --tail=40 proxy backend install >&2' EXIT; \
	sh docker-dev.sh up --build -d --wait; \
	address=$$(docker compose port proxy 443); port=$${address##*:}; \
	suffix=""; if [ "$$port" != 443 ]; then suffix=":$$port"; fi; \
	url="https://localhost$$suffix"; \
	for endpoint in /api/health ""; do \
		tries=1; \
		until curl -skf -o /dev/null --max-time 5 "$$url$$endpoint"; do \
			if [ "$$tries" -ge 15 ]; then curl -sSkf -o /dev/null --max-time 5 "$$url$$endpoint" || exit; break; fi; \
			tries=$$((tries + 1)); \
			sleep 2; \
		done; \
	done; \
	host=$${PUBLIC_HOST:-$$(docker compose exec -T proxy printenv PUBLIC_HOST)}; \
	trap - EXIT; \
	printf '\nReady at %s\n' "$$url"; \
	case "$$host" in *:*) host="[$$host]" ;; esac; \
	if [ "$$host" != localhost ]; then printf 'LAN: https://%s%s\n' "$$host" "$$suffix"; fi
	@if grep -q '^FORTY_TWO_CLIENT_ID=' .env; then sh check-42.sh; fi

# Stop the stack. The database and installed packages are kept.
down:
	docker compose down

# Unit and e2e tests in a temporary container, including unpushed changes.
test: prepare
	sh docker-dev.sh test

# Remove what can be rebuilt. The next make up reinstalls the packages. The database and
# the avatars are kept. So is npm's download cache (npm_cache), which saves downloading everything again.
# The last two volumes are from before backend and frontend shared one node_modules volume.
clean: down
	project=$$(docker compose config | sed -n 's/^name: //p'); \
	docker volume rm -f $${project}_node_modules $${project}_backend_workspace_node_modules \
		$${project}_backend_node_modules $${project}_frontend_node_modules
	rm -rf shared/dist backend/dist frontend/dist backend/src/generated

# Also delete the database, avatars, certificates and images. .env is kept.
fclean: clean
	docker compose down -v --rmi all
	rm -rf match_history

# Rebuild from clean, not fclean, so a habitual make re can't wipe the database
re: clean up
