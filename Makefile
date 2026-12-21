# Help sections use '# -- NAME -- #'. Put one '## Description' directly
# above each public target. Use '#' for internal comments. Dot targets are hidden.

# -- MAKE SETTINGS -- #

.DEFAULT_GOAL:= all
.NOTPARALLEL:
.DELETE_ON_ERROR:
.PHONY: all clean re fclean dev prod down logs ps setup test doctor help

# -- VARIABLES -- #

COMPOSE_DEV:= sh scripts/docker-dev.sh dev
COMPOSE_PROD:= sh scripts/docker-dev.sh prod

# Removed by 'clean': host build output.
BUILD_OUTPUT:= shared/dist backend/dist frontend/dist backend/src/generated
# Shared external volumes created by docker-dev.sh; removed by 'fclean'.
SHARED_VOLUMES:= ft_transcendence_db_data ft_transcendence_avatars \
	ft_transcendence_caddy_data ft_transcendence_match_data
# Locally built images removed by 'fclean'. Downloaded images (caddy, postgres)
# are kept.
BUILT_IMAGES:= pointblank-dev pointblank-prod pointblank-proxy

IMPORT_LIB:= . scripts/lib.sh
# Usage: $(LOG) <info|warn|die> "the string you want to log"
LOG:= $(IMPORT_LIB) &&
# Usage: $(PROMPT) "<confirmation message>"
PROMPT:= $(IMPORT_LIB) && . scripts/prompt.sh && ask_confirm

# -- BASE COMMANDS -- #

## Run dev (default)
all: dev

## Stop both stacks and remove build output
clean: down
	@rm -rf $(BUILD_OUTPUT)

## Run clean, then all
re: clean all

## Clean and remove shared data volumes and built images (FORCE=1 skips confirmation)
fclean:
	@$(PROMPT) "Delete the database, avatars, certificates, match history and our images?"
	@$(MAKE) --no-print-directory clean
	@$(COMPOSE_DEV) down --volumes --remove-orphans >/dev/null 2>&1 || true
	@$(COMPOSE_PROD) down --volumes --remove-orphans >/dev/null 2>&1 || true
	@docker volume rm -f $(SHARED_VOLUMES) >/dev/null 2>&1 || true
	@docker image rm --force $(BUILT_IMAGES) >/dev/null 2>&1 || true

# -- DOCKER COMMANDS -- #

## Build and start dev mode locally in the background, then print URLs
dev: .env
	@$(COMPOSE_PROD) down --remove-orphans >/dev/null 2>&1 || true
	@$(COMPOSE_DEV) up --build -d --wait
	@sh scripts/urls.sh dev $(COMPOSE_DEV)

## Build and start production mode publicly in the background, then print URLs
prod: .env
	@$(COMPOSE_DEV) down --remove-orphans >/dev/null 2>&1 || true
	@$(COMPOSE_PROD) build backend
	@$(COMPOSE_PROD) build proxy
	@$(COMPOSE_PROD) up -d --wait
	@sh scripts/urls.sh prod $(COMPOSE_PROD)

## Stop and remove dev and prod Compose containers and networks, keeping volumes
down:
	@$(COMPOSE_DEV) down --remove-orphans >/dev/null 2>&1 || true
	@$(COMPOSE_PROD) down --remove-orphans >/dev/null 2>&1 || true

## Follow logs of the active stack (MODE=dev|prod overrides; S=service, N=lines)
logs: .env
	@mode=$(MODE); \
	if [ -z "$$mode" ]; then \
		if [ -n "$$(docker ps -q --filter label=com.docker.compose.project=pointblank-prod)" ]; then \
			mode=prod; \
		else \
			mode=dev; \
		fi; \
	fi; \
	sh scripts/docker-dev.sh "$$mode" logs --follow $(if $(N),--tail=$(N)) $(S)

## Show dev and prod Compose containers, including stopped ones
ps: .env
	@$(LOG) info "=== Dev containers ==="
	@$(COMPOSE_DEV) ps --all
	@$(LOG) info "=== Prod containers ==="
	@$(COMPOSE_PROD) ps --all

# -- SPECIAL COMMANDS -- #

## Create or complete .env ('AUTO=1' -> auto mode)
setup:
	@sh scripts/setup.sh $(if $(filter 1,$(AUTO)),--auto)

## Run unit and end-to-end tests
test: .env
	@$(COMPOSE_PROD) down --remove-orphans >/dev/null 2>&1 || true
	@sh scripts/test.sh $(COMPOSE_DEV)

## Diagnostic report
doctor:
	@sh scripts/doctor.sh

## List documented targets by section
help:
	@$(LOG) info "list of all targets in the Makefile"
	@awk -f scripts/makefile-help.awk Makefile

# -- INTERNAL -- #

.env:
	@$(LOG) die "'.env' file is missing: create one, or run 'make setup'"
