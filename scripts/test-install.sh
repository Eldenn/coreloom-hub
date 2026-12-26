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
  docker build --quiet --build-arg "HUB_VERSION=$1" --tag "coreloom-hub-test:$1" .
  sh scripts/render-release.sh "$1" "coreloom-hub-test:$1" "$work/release"
}

server=
finish() {
  status=$?
  [ -z "$server" ] || kill "$server"
  if [ "$status" -ne 0 ]; then
    docker compose --project-name coreloom-hub logs --no-color || true
  fi
  if [ "$status" -ne 0 ] || [ -z "${KEEP:-}" ]; then
    docker compose --project-name coreloom-hub down || true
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
[ "$(docker port coreloom-hub-traefik-1)" = "8080/tcp -> 127.0.0.1:$HUB_HTTP_PORT" ]
[ "$(stat -c %a "$installed/.env")" = 600 ]

step "Update: new version, same key and port"
key=$(grep HUB_APP_KEY "$installed/.env")
release 0.0.2-test
curl -fsS "$CORELOOM_RELEASE_URL/install.sh" | env -u HUB_HTTP_PORT sh
version 0.0.2-test
[ "$(grep HUB_APP_KEY "$installed/.env")" = "$key" ]

step "Stop, start"
"$cli" hub stop
if curl -fsS "$hub/api/health" 2>/dev/null; then
  echo "The Hub still answers." >&2
  exit 1
fi
docker port coreloom-hub-traefik-1 >/dev/null
"$cli" hub start
version 0.0.2-test

if [ -n "${KEEP:-}" ]; then
  step "The Hub stays at $hub"
  exit
fi

step "Uninstall"
"$cli" hub uninstall
[ -z "$(docker ps --all --quiet --filter label=com.docker.compose.project=coreloom-hub)" ]
[ -f "$installed/.env" ]
