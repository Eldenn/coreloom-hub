#!/bin/sh
# Writes the files of a release: install.sh and what it downloads.
# Usage: render-release.sh <version> <image of the Hub> <image of the engine> <folder>
set -eu
version=$1 image=$2 engine=$3 out=$4

cd "$(dirname "$0")/.."
mkdir -p "$out"
sed "s|__HUB_VERSION__|$version|" install/install.sh >"$out/install.sh"
sed "s|__HUB_IMAGE__|$image|; s|__ENGINE_IMAGE__|$engine|" install/compose.yaml >"$out/compose.yaml"
cp install/coreloom "$out"
if grep -n '__[A-Z_]*__' "$out/install.sh" "$out/compose.yaml"; then
  echo "A placeholder is left in the release." >&2
  exit 1
fi
