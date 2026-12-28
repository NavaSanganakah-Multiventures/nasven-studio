#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
output="${1:-$PWD/../Nasven-Studio-Termux.sh}"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
npm run build
git ls-files -z -- server src tests extensions sample-workspace docs scripts/termux/start.sh config/brand.json index.html vite.config.js package.json package-lock.json README.md | tar --null -T - -cf - | tar -xf - -C "$stage"
cp -R dist "$stage/"
sed -i "/fonts.googleapis.com/d; /fonts.gstatic.com/d" "$stage/dist/index.html"
npm ci --prefix "$stage" --omit=dev --ignore-scripts --no-audit --no-fund
if find "$stage/node_modules" -name '*.node' -print -quit | grep -q .; then echo 'Unexpected native dependency'; exit 1; fi
cat scripts/termux/install.sh > "$output"
tar -C "$stage" -czf - . >> "$output"
sha256sum "$output"
