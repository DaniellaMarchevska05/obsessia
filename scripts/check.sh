#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
uv sync --frozen --group evaluation
uv run --group evaluation ruff check backend evaluation scripts
uv run --group evaluation pytest -q
uv run --group evaluation python -m evaluation.run --gate --output evaluation/results/ranking.json
DEEPEVAL_TELEMETRY_OPT_OUT=YES uv run --group evaluation python -m evaluation.deepeval_gate
npm --prefix frontend ci
npm --prefix frontend run build
mkdir -p .runtime
ALLOWED_ORIGINS=http://localhost:5174 uv run uvicorn evaluation.e2e_server:app --host 127.0.0.1 --port 8001 --no-access-log > .runtime/e2e.log 2>&1 &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT
api_ready=0
for attempt in $(seq 1 30); do
  echo "API readiness attempt ${attempt}"
  if ! kill -0 "$api_pid" 2>/dev/null; then
    echo "Fixture API exited before becoming ready; see .runtime/e2e.log" >&2
    exit 1
  fi
  if curl -fsS http://127.0.0.1:8001/api/health > /dev/null; then
    api_ready=1
    break
  fi
  sleep 1
done
if [ "$api_ready" -ne 1 ]; then
  echo "Fixture API did not become ready; see .runtime/e2e.log" >&2
  exit 1
fi
npm --prefix frontend run test:e2e
