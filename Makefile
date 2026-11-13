.PHONY: up down test clean fclean re

# Build and start the stack in the background. --wait returns once every healthcheck passes;
# curl then checks the site end to end through Caddy.
up:
	docker compose up --build -d --wait
	@curl -skf -o /dev/null --retry 90 --retry-delay 2 --retry-all-errors https://localhost
	@echo "Ready at https://localhost"

# Stop the stack. The database and installed packages are kept.
down:
	docker compose down

# Unit and e2e tests in a temporary container, including unpushed changes. Stop the stack first
# if package-lock.json changed: the install then replaces node_modules under the running servers.
test:
	docker compose run --rm backend sh -c "sh docker-install-deps.sh && npm run prisma:generate -w @pointblank/backend && npm test && npm run test:e2e"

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
