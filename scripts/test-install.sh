#!/bin/sh
# Installs the Hub from this repository the way people do, in a folder of its own, then checks it.
# KEEP=1 leaves it running at the end, for the browser tests.
set -eu
cd "$(dirname "$0")/.."

work=$(mktemp -d)
export HOME="$work/home" HUB_HTTP_PORT="${HUB_HTTP_PORT:-8480}"
export CORELOOM_RELEASE_URL=http://127.0.0.1:8481
unset CORELOOM_HOME
mkdir "$HOME"
hub=http://hub.coreloom.localhost:$HUB_HTTP_PORT
cli=$HOME/.local/bin/coreloom
installed=$HOME/.coreloom/hub

# Docker reads its settings, its Compose plugin included, from the home folder.
export DOCKER_CONFIG="${DOCKER_CONFIG:-$(getent passwd "$(id -u)" | cut -d: -f6)/.docker}"

step() { printf '\n== %s\n' "$1"; }
version() { curl -fsS "$hub/api/health" | grep -q "\"version\":\"$1\""; }

if docker compose ls --all --quiet | grep -qx coreloom-hub; then
  echo "A Hub is already installed here: this test would replace it." >&2
  exit 1
fi

release() {
  docker build --quiet --target hub --build-arg "HUB_VERSION=$1" --tag coreloom-hub-test:real .
  # The Hub as it is released, with one more app in its catalog.
  mkdir -p "$work/catalog"
  cp -R "${TEST_CATALOG:-catalog}/." "$work/catalog"
  node scripts/test-apps.mjs catalog "$work/catalog"
  printf 'FROM coreloom-hub-test:real\nCOPY . /app/catalog\n' |
    docker build --quiet --file - --tag "coreloom-hub-test:$1" "$work/catalog"
  docker build --quiet --target engine --tag "coreloom-hub-engine-test:$1" .
  sh scripts/render-release.sh "$1" "coreloom-hub-test:$1" "coreloom-hub-engine-test:$1" "$work/release"
}

server=
finish() {
  status=$?
  [ -z "$server" ] || kill "$server"
  if [ "$status" -ne 0 ]; then
    docker compose --project-name coreloom-hub logs --no-color || true
  fi
  if [ "$status" -ne 0 ] || [ -z "${KEEP:-}" ]; then
    # The Hub first: Traefik is in the networks of the apps.
    for project in coreloom-hub coreloom-notes coreloom-uml coreloom-crew coreloom-auth; do
      docker compose --project-name "$project" down --volumes || true
    done
    rm -rf "$work"
  fi
}
trap finish EXIT

step "Install"
release 0.0.1-test
node -e '
  const { createServer } = require("node:http")
  const { readFile } = require("node:fs")
  createServer((request, response) =>
    readFile(process.argv[1] + request.url, (error, file) =>
      response.writeHead(error ? 404 : 200).end(file)),
  ).listen(8481, "127.0.0.1")
' "$work/release" &
server=$!
curl -fsS --retry 20 --retry-connrefused --retry-delay 1 "$CORELOOM_RELEASE_URL/install.sh" | sh
version 0.0.1-test
curl -fsS "$hub/" | grep -q '<div id="root">'

step "Only the address of the Hub answers, and only from this machine"
[ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$HUB_HTTP_PORT/")" = 404 ]
[ "$(docker port coreloom-hub-traefik-1)" = "$HUB_HTTP_PORT/tcp -> 127.0.0.1:$HUB_HTTP_PORT" ]
[ "$(stat -c %a "$installed/.env")" = 600 ]

step "Closed without a code"
[ "$(curl -s -o /dev/null -w '%{http_code}' "$hub/api/apps")" = 401 ]
"$cli" hub unlock | grep -Eq '^Code: [A-Z0-9]{4}-[A-Z0-9]{4} '

step "Install two apps that sign people in with each other"
node scripts/test-apps.mjs install

step "Update: new version, same key and port"
key=$(grep HUB_APP_KEY "$installed/.env")
release 0.0.2-test
curl -fsS "$CORELOOM_RELEASE_URL/install.sh" | env -u HUB_HTTP_PORT sh
version 0.0.2-test
[ "$(grep HUB_APP_KEY "$installed/.env")" = "$key" ]
node scripts/test-apps.mjs check
if curl -fsS "$CORELOOM_RELEASE_URL/install.sh" | HUB_HTTP_PORT=8499 sh; then
  echo "The port changed under the apps." >&2
  exit 1
fi

step "Stop, start"
"$cli" hub stop
if curl -fsS "$hub/api/health" 2>/dev/null; then
  echo "The Hub still answers." >&2
  exit 1
fi
node scripts/test-apps.mjs sign-in
"$cli" hub start
version 0.0.2-test

step "A new Traefik finds the apps again"
docker compose --project-directory "$installed" up --detach --wait --force-recreate traefik
"$cli" hub start
node scripts/test-apps.mjs check

step "Update an app, and put back one that does not start"
node scripts/test-apps.mjs update

step "Uninstall the apps"
if "$cli" hub uninstall; then
  echo "The Hub left with apps still installed." >&2
  exit 1
fi
node scripts/test-apps.mjs uninstall

if [ -n "${KEEP:-}" ]; then
  # The same Hub, once a new version of the test app is out: see apps/web/e2e/update.spec.ts.
  node scripts/test-apps.mjs catalog "$work/catalog" 1.1.0
  printf 'FROM coreloom-hub-test:0.0.2-test\nCOPY . /app/catalog\n' |
    docker build --quiet --file - --tag coreloom-hub-test:next "$work/catalog"
  # And before the last version of Crew was out: see apps/web/e2e/crew.spec.ts.
  newest=$(find catalog/coreloom-crew -mindepth 1 -maxdepth 1 -exec basename {} \; | sort -V | tail -n 1)
  printf 'FROM coreloom-hub-test:0.0.2-test\nUSER root\nRUN rm -r /app/catalog/coreloom-crew/%s\nUSER node\n' "$newest" |
    docker build --quiet --tag coreloom-hub-test:before -
  step "The Hub stays at $hub"
  exit
fi

step "Uninstall"
"$cli" hub uninstall
[ -z "$(docker ps --all --quiet --filter label=com.docker.compose.project=coreloom-hub)" ]
[ -f "$installed/.env" ]
