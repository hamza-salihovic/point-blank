#!/bin/sh
set -eu

cd "$(dirname "$0")"

# Install into the node_modules volumes when they are empty or package-lock.json has changed
# since the last install. npm ci empties node_modules first, so the copy of the lockfile is
# only there after an install that finished. The copy is taken before the install, so a
# lockfile that changes during it (a pull) still differs and is installed on the next start.
if ! cmp -s package-lock.json node_modules/.installed-package-lock.json; then
	installing=$(mktemp)
	cp package-lock.json "$installing"
	npm ci
	mv "$installing" node_modules/.installed-package-lock.json
	# npm's download cache stays in the npm_cache volume, so the next install takes most
	# packages from there. Anything else cached here would end up in the container's layer.
	rm -rf "$HOME/.cache"
fi
