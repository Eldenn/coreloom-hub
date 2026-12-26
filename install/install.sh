#!/bin/sh
# Installs Coreloom Hub, or updates it: run it again to get the version it was downloaded for.
#
#   HUB_HTTP_PORT   port of the Hub on this machine (80, or the one of the previous installation)
#   CORELOOM_HOME   where its files go (~/.coreloom)
set -eu

VERSION=__HUB_VERSION__
RELEASE_URL=${CORELOOM_RELEASE_URL:-https://github.com/Eldenn/coreloom-hub/releases/download/v$VERSION}

fail() {
  echo "Error: $1" >&2
  exit 1
}

check_docker() {
  command -v curl >/dev/null || fail "curl is missing."
  command -v docker >/dev/null ||
    fail "Docker is missing. Install it first: https://docs.docker.com/get-started/get-docker/"
  docker info >/dev/null 2>&1 ||
    fail "Docker does not answer. Start it, and check that your user may use it: docker info"
  # The first versions that let a container keep its way out when it joins another network.
  check_version "Docker Engine" "$(docker version --format '{{.Server.Version}}')" 28.0.0
  compose_version=$(docker compose version --short 2>/dev/null) || fail "Docker Compose is missing."
  check_version "Docker Compose" "${compose_version#v}" 2.33.1
}

check_version() {
  oldest=$(printf '%s\n%s\n' "$2" "$3" | sort -V | head -n 1)
  [ "$oldest" = "$3" ] || fail "$1 $2 is too old: $3 is needed."
}

random_key() {
  head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
}

read_setting() {
  if [ -f "$dir/.env" ]; then sed -n "s/^$1=//p" "$dir/.env"; fi
}

write_settings() {
  # The key encrypts what the Hub stores: a new one would make it unreadable.
  key=$(read_setting HUB_APP_KEY)
  port=${HUB_HTTP_PORT:-$(read_setting HUB_HTTP_PORT)}
  port=${port:-80}
  # The apps, and the services they sign in with, know their addresses with the port in it.
  if [ "$port" != "$(read_setting HUB_HTTP_PORT)" ] &&
    [ -n "$(docker ps --all --quiet --filter label=coreloom.app)" ]; then
    fail "the port cannot change while apps are installed."
  fi
  (
    umask 077
    printf 'HUB_APP_KEY=%s\nHUB_HTTP_PORT=%s\n' "${key:-$(random_key)}" "$port" >"$dir/.env.new"
  )
  mv "$dir/.env.new" "$dir/.env"
}

download() {
  curl -fsSL "$RELEASE_URL/$1" -o "$2.new" || fail "could not download $RELEASE_URL/$1"
  mv "$2.new" "$2"
}

# Nothing runs before the last line: a download cut short does nothing.
main() {
  check_docker
  dir=${CORELOOM_HOME:-$HOME/.coreloom}/hub
  bin=$HOME/.local/bin
  mkdir -p "$dir" "$bin"

  echo "Installing Coreloom Hub $VERSION in $dir"
  download compose.yaml "$dir/compose.yaml"
  download coreloom "$bin/coreloom"
  chmod +x "$bin/coreloom"
  write_settings
  docker compose --project-directory "$dir" up --detach --wait --remove-orphans ||
    fail "the Hub did not start. If port $port is taken, choose another one: HUB_HTTP_PORT=8080"

  # A new Traefik has left the networks of the apps: the engine puts it back when it starts.
  docker compose --project-directory "$dir" restart engine
  docker compose --project-directory "$dir" up --detach --wait

  url=http://hub.coreloom.localhost
  [ "$port" = 80 ] || url=$url:$port
  echo
  echo "Coreloom Hub is ready: $url"
  # The Hub opens to whoever can read this terminal.
  docker compose --project-directory "$dir" exec -T hub node ace.js hub:unlock
  echo
  case ":$PATH:" in
    *":$bin:"*) echo "From a terminal: coreloom hub status" ;;
    *) echo "From a terminal: $bin/coreloom hub status (add $bin to your PATH to shorten it)" ;;
  esac
}

main
