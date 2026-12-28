set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
if ! command -v node >/dev/null || ! command -v git >/dev/null; then
  echo "Updating signed Termux package lists…"
  apt-get -o Acquire::Retries=2 -o APT::Update::Error-Mode=any update
  echo "Installing Node.js and Git…"
  apt-get -o Acquire::Retries=2 -o Dpkg::Options::=--force-confold install -y nodejs-lts git
fi
node --version
git --version
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)'
cd "$HOME"
release=$(sha256sum "$NASVEN_ASSETS/studio.tar.gz" "$NASVEN_ASSETS/main.mjs" | sha256sum)
if [[ ! -f "$HOME/.studio-v3/ready" || $(<"$HOME/.studio-v3/ready") != "$release" ]]; then
  mkdir -p .studio-v3
  tar -xzf "$NASVEN_ASSETS/studio.tar.gz" -C .studio-v3
  cd .studio-v3
  cp "$NASVEN_ASSETS/main.mjs" .
  node -e "require('express');require('cors')"
  test -s dist/index.html
  printf '%s\n' "$release" > ready
fi
cd "$HOME/.studio-v3"
export AGENT_STUDIO_DATA_DIR="$HOME/.studio-state"
exec node main.mjs
