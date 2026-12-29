#!/usr/bin/env bash
# Builds, serves dist on :5199, captures every view at desktop and phone sizes, verifies the files.
set -euo pipefail
cd "$(dirname "$0")/.."
out=unslop
rm -f "$out"/shot-*.png
bunx vite preview --port 5199 --strictPort >/tmp/open-aohi-preview.log 2>&1 &
srv=$!
trap 'kill $srv' EXIT
for _ in $(seq 40); do curl -sf http://127.0.0.1:5199/ >/dev/null && break; sleep 0.25; done
log=$( { node .unlazy/shot.mjs "$out/shot" 1440 900 dark; node .unlazy/shot.mjs "$out/shot" 390 844 dark; } 2>&1 )
echo "$log"
if grep -q ERRORS <<<"$log"; then exit 1; fi
n=$(ls "$out"/shot-{1440,390}-dark-{connect,overview,ports,otaflash,inspector}.png | wc -l)
[ "$n" -eq 10 ] && echo "10 screenshots captured, no console errors"
