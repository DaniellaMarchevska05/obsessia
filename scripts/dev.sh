#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v uv >/dev/null 2>&1; then
  if [ -x "$HOME/.local/bin/uv" ]; then
    export PATH="$HOME/.local/bin:$PATH"
  else
    echo "Install uv first: https://docs.astral.sh/uv/getting-started/installation/" >&2
    exit 1
  fi
fi
uv sync --frozen
npm --prefix frontend ci
mkdir -p .runtime
backend_args=()
if [ -f .env ]; then backend_args=(--env-file .env); fi
export ALLOWED_ORIGINS="${ALLOWED_ORIGINS:-http://localhost:5174,http://127.0.0.1:5174,http://localhost:5173}"
export VITE_PROXY_TARGET="${VITE_PROXY_TARGET:-http://127.0.0.1:8010}"
uv run "${backend_args[@]}" uvicorn app.main:app --host 127.0.0.1 --port 8010 --no-access-log &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT INT TERM
npm --prefix frontend run dev -- --host 127.0.0.1 --port 5174 --strictPort
