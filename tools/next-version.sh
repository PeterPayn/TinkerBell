#!/usr/bin/env bash
# Usage: tools/next-version.sh desktop|android
# Takes the highest version of VERSION-DESKTOP and VERSION-ANDROID, adds 1 to the third number,
# writes it to the file of the given platform only (so two parallel builds never edit the same file)
# and prints it. Both builds started together get the same number.
set -euo pipefail
platform="${1:?desktop or android}"
case "$platform" in desktop) file=VERSION-DESKTOP ;; android) file=VERSION-ANDROID ;; *) echo "unknown platform" >&2; exit 1 ;; esac
cd "$(dirname "$0")/.."
top=$(cat VERSION-DESKTOP VERSION-ANDROID | tr -d '\r' | sort -V | tail -1)
IFS=. read -r major minor patch <<<"$top"
next="$major.$minor.$((patch + 1))"
echo "$next" > "$file"
echo "$next"
