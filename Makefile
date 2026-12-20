.DEFAULT_GOAL := dev
.DELETE_ON_ERROR:

# Bootstrap a new checkout once. Never rewrite a developer's existing settings.
.env:
	@set -eC; umask 077; \
	secret=$$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n'); \
	test "$${#secret}" -eq 64; \
	JWT_SECRET="$$secret" awk '/^JWT_SECRET=/ { $$0 = "JWT_SECRET=" ENVIRON["JWT_SECRET"] } 1' < .env.example > .env
	@echo "Created .env with a new local JWT secret"

# Read the published HTTPS port back from the running stack.
define ready-url
	@address=$$(sh docker-dev.sh $(1) port proxy 443); port=$${address##*:}; \
		suffix=""; [ "$$port" = 443 ] || suffix=":$$port"; \
		printf 'Ready at https://localhost%s\n' "$$suffix"
endef

# Shared data volumes outlive both compose projects; create them once.
define ensure-volumes
	@for v in ft_transcendence_db_data ft_transcendence_avatars ft_transcendence_caddy_data ft_transcendence_match_data; do \
		docker volume create $$v >/dev/null; \
	done
endef

dev: .env
	$(call ensure-volumes)
	@sh docker-dev.sh prod down --remove-orphans >/dev/null 2>&1 || true
	@sh docker-dev.sh dev up -d --wait
	$(call ready-url,dev)

prod: .env
	$(call ensure-volumes)
	@sh docker-dev.sh dev down --remove-orphans >/dev/null 2>&1 || true
	@sh docker-dev.sh prod build backend
	@sh docker-dev.sh prod build proxy
	@sh docker-dev.sh prod up -d --wait
	$(call ready-url,prod)

lan: .env
	$(call ensure-volumes)
	@host=$$(sh docker-dev.sh lan-ip); \
		printf 'Detected LAN IP: %s\n' "$$host"; \
		sh docker-dev.sh prod down --remove-orphans >/dev/null 2>&1 || true; \
		PUBLIC_HOST=$$host sh docker-dev.sh dev up -d --wait; \
		address=$$(sh docker-dev.sh dev port proxy 443); port=$${address##*:}; \
		suffix=""; [ "$$port" = 443 ] || suffix=":$$port"; \
		printf 'Ready at https://localhost%s\n' "$$suffix"; \
		printf 'LAN: https://%s%s\n' "$$host" "$$suffix"

down:
	@sh docker-dev.sh dev down --remove-orphans >/dev/null 2>&1 || true
	@sh docker-dev.sh prod down --remove-orphans >/dev/null 2>&1 || true

logs:
	@sh docker-dev.sh dev logs -f

test: .env
	$(call ensure-volumes)
	@sh docker-dev.sh prod down --remove-orphans >/dev/null 2>&1 || true
	@sh docker-dev.sh dev up -d --wait db
	@sh docker-dev.sh dev run --rm --no-deps backend sh -ec 'npm run build -w @pointblank/shared && npm run prisma:generate -w @pointblank/backend && npm test && npm run test:e2e'

check-42:
	@sh check-42.sh --live

prepare: .env
	$(call ensure-volumes)

doctor: .env
	@docker version --format 'Docker Engine {{.Server.Version}}' || true; \
	docker compose version || true; \
	sh docker-dev.sh dev config --quiet; \
	sh docker-dev.sh prod config --quiet; \
	sh docker-dev.sh dev ps -a || true

clean: down
	@rm -rf shared/dist backend/dist frontend/dist backend/src/generated

up: dev
re: clean dev

fclean:
	@sh docker-dev.sh dev down -v --rmi all --remove-orphans >/dev/null 2>&1 || true
	@sh docker-dev.sh prod down -v --rmi all --remove-orphans >/dev/null 2>&1 || true
	@rm -rf match_history
	@docker volume rm -f ft_transcendence_db_data ft_transcendence_avatars ft_transcendence_caddy_data \
		ft_transcendence_match_data ft_transcendence_caddy_config ft_transcendence_node_modules \
		ft_transcendence_backend_workspace_node_modules ft_transcendence_npm_cache >/dev/null 2>&1 || true

.PHONY: dev prod up re lan down logs test check-42 prepare doctor clean fclean
