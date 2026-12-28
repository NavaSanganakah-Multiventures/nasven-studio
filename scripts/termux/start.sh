#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$HOME/.nasven-studio/current"
export AGENT_STUDIO_DATA_DIR="$HOME/.nasven-studio/state"
export SHELL="$(command -v bash)"
export HOST=127.0.0.1
export PORT="${PORT:-4100}"
node server/index.js &
pid=$!
trap 'kill -TERM "$pid" 2>/dev/null || true' EXIT
trap 'exit 0' INT TERM
node --input-type=module <<'JS'
const base = 'http://127.0.0.1:' + process.env.PORT;
for (let i = 0; i < 60; i++) {
  try {
    const health = await (await fetch(base + '/api/health')).json();
    if (health.ok && (await (await fetch(base)).text()).includes('id="root"')) process.exit(0);
  } catch {}
  await new Promise(resolve => setTimeout(resolve, 250));
}
throw Error('Studio did not start. Check port and server logs.');
JS
kill -0 "$pid"
echo "Open http://127.0.0.1:$PORT in Chrome. Keep Termux running. Ctrl+C stops Studio."
if [[ -z "${NASVEN_ANDROID:-}" ]] && command -v termux-open-url >/dev/null; then termux-open-url "http://127.0.0.1:$PORT" || true; fi
wait "$pid"
