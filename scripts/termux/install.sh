#!/usr/bin/env bash
set -euo pipefail
umask 077
installer=$(realpath "$0")
cd "$HOME"
if command -v pkg >/dev/null; then
  packages=()
  if ! command -v node >/dev/null; then packages+=(nodejs-lts); fi
  for tool in git tar gzip; do
    if ! command -v "$tool" >/dev/null; then packages+=("$tool"); fi
  done
  if (( ${#packages[@]} )); then
    pkg update -y
    pkg install -y "${packages[@]}"
  fi
fi
git --version
node -e 'if (Number(process.versions.node.split(".")[0]) < 20) throw Error("Use Node.js 20 or newer in Termux")'
root="$HOME/.nasven-studio"
mkdir -p "$root/releases" "$root/state"
app=$(mktemp -d "$root/releases/app.XXXXXXXX")
line=$(awk '/^__NASVEN_ARCHIVE__$/ {print NR + 1; exit}' "$installer")
tail -n +"$line" "$installer" | tar -xzf - -C "$app"
cd "$app"
node --input-type=module -e "import 'express'; import 'cors'; import 'marked'; import 'dompurify'"
test -s dist/index.html
test -s server/index.js
ln -s "$app" "$app.link"
mv -Tf "$app.link" "$root/current"
ln -sfT "$root/current/scripts/termux/start.sh" "$root/start"
echo 'Installed. Next time run: bash ~/.nasven-studio/start'
exec bash "$root/current/scripts/termux/start.sh"
__NASVEN_ARCHIVE__
