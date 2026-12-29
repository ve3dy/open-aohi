#!/usr/bin/env bash
set -euo pipefail

bunx vite preview --port 5199 --strictPort >/tmp/open-aohi-preview-gate.log 2>&1 &
PID=$!
cleanup() {
  kill "$PID" 2>/dev/null || true
  pkill -f 'vite preview --port 5199' 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 40); do
  if curl -sf http://127.0.0.1:5199/ >/dev/null; then
    break
  fi
  sleep 0.25
done

node .unlazy/flows.mjs
echo "ALL_FLOWS_OK"
