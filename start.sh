#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
cd "$PROJECT_DIR"
PORT="${PORT:-3000}"
OPENCODE_WEB_DIR="${OPENCODE_WEB_DIR:-${RUNNER_TEMP:-/home/runner/work/_temp}/omgithub-web}"
export PORT OPENCODE_WEB_DIR

timed() { /usr/bin/time -p "$@"; }
timed pwd

# This game is a dependency-free static project. If a package manifest is added
# later, install its dependencies before building.
if [[ -f package.json ]]; then
  if [[ -f package-lock.json ]]; then
    timed npm ci --no-audit --no-fund
  else
    timed npm install --no-audit --no-fund
  fi
fi

if [[ ! -f game/index.html ]]; then
  timed bash -c 'printf "%s\\n" "Missing game/index.html" >&2; exit 1'
fi

timed rm -rf "$PROJECT_DIR/dist"
timed mkdir -p "$PROJECT_DIR/dist" "$OPENCODE_WEB_DIR"
timed cp -a "$PROJECT_DIR/game/." "$PROJECT_DIR/dist/"
timed node -e 'const fs=require("node:fs"); const p=process.argv[1]; const d=process.argv[2]; fs.writeFileSync(p, JSON.stringify({project:d, directory: d + "/dist"}));' "$OPENCODE_WEB_DIR/deployment-output.json" "$PROJECT_DIR"

# Keep the server in the foreground so the controller can own and supervise it.
timed python3 -m http.server "$PORT" --bind 0.0.0.0 --directory "$PROJECT_DIR/dist"
