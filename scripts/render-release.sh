#!/bin/sh
# Writes the files of a release: install.sh, compose.yaml and the coreloom command.
# Usage: render-release.sh <version> <image> <folder>
set -eu
version=$1 image=$2 out=$3

cd "$(dirname "$0")/.."
mkdir -p "$out"
sed "s|__HUB_VERSION__|$version|" install/install.sh >"$out/install.sh"
sed "s|__HUB_IMAGE__|$image|" install/compose.yaml >"$out/compose.yaml"
cp install/coreloom "$out/coreloom"
if grep -n '__HUB_' "$out/install.sh" "$out/compose.yaml"; then
  echo "A placeholder is left in the release." >&2
  exit 1
fi
