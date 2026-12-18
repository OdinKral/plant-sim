#!/usr/bin/env bash
# Serve plant-sim on this machine only (127.0.0.1). Ctrl-C stops it.
set -euo pipefail
PORT="${PLANT_SIM_PORT:-8797}"
# Serves the repo root, the same layout GitHub Pages serves: / is the landing page, the pages live in /src/.
DIR="$(cd "$(dirname "$0")" && pwd)"
echo "plant-sim: http://127.0.0.1:${PORT}/  (plant: /src/index.html)"
exec python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$DIR"
