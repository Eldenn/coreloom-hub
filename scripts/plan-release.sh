#!/bin/sh
# Says what to release: the version of the Hub, and the commit that set it. Nothing when that version
# is already out, or before the first one. Read by .github/workflows/release.yml.
set -eu
cd "$(dirname "$0")/.."
file=apps/api/package.json

version=$(node -p "require('./$file').version")
if [ "$version" = 0.0.0 ]; then
  echo "No version yet." >&2
  exit 0
fi
if gh release view "v$version" >/dev/null 2>&1; then
  echo "v$version is already released." >&2
  exit 0
fi
ref=$(git log -1 --format=%H -G'"version":' -- "$file")
echo "Releasing v$version from $ref." >&2
echo "version=$version"
echo "ref=$ref"
