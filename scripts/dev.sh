#!/usr/bin/env bash
set -euo pipefail

docker compose up -d --wait --wait-timeout 90

https_address=$(docker compose port caddy 8443)
export TANDAAN_PUBLIC_ORIGIN="https://localhost:${https_address##*:}"
export PORT="${TANDAAN_WEB_PORT:-3000}"

printf 'Tandaan is served through %s\n' "$TANDAAN_PUBLIC_ORIGIN"
exec turbo dev "$@"
