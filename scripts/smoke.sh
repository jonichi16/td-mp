#!/usr/bin/env bash
set -euo pipefail

artifacts=$(mktemp -d)
compose=(docker compose --project-name "tandaan-smoke-$$")
backend_pid=
web_pid=

cleanup() {
  local status=$?
  trap - EXIT
  if ((status != 0)); then
    for log in "$artifacts"/*.log; do
      if [[ -f "$log" ]]; then
        printf '\n%s\n' "$(basename "$log")"
        cat "$log"
      fi
    done
    "${compose[@]}" logs --no-color || true
  fi
  for pid in "$backend_pid" "$web_pid"; do
    if [[ -n "$pid" ]]; then
      kill "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
    fi
  done
  "${compose[@]}" down --volumes || status=1
  rm -rf "$artifacts"
  exit "$status"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

export TANDAAN_WEB_PORT=13000 TANDAAN_BACKEND_PORT=18080
export TANDAAN_POSTGRES_PORT=0 TANDAAN_SMTP_PORT=0 TANDAAN_MAILPIT_PORT=0 TANDAAN_HTTPS_PORT=0

"${compose[@]}" up -d --wait --wait-timeout 90

postgres_address=$("${compose[@]}" port postgres 5432)
smtp_address=$("${compose[@]}" port mailpit 1025)
mailpit_address=$("${compose[@]}" port mailpit 8025)
https_address=$("${compose[@]}" port caddy 8443)
export TANDAAN_POSTGRES_PORT=${postgres_address##*:}
TANDAAN_SMOKE_POSTGRES_CONTAINER=$("${compose[@]}" ps -q postgres)
export TANDAAN_SMOKE_POSTGRES_CONTAINER
export TANDAAN_SMTP_PORT=${smtp_address##*:}
export TANDAAN_MAILPIT_ORIGIN="http://$mailpit_address"
export TANDAAN_PUBLIC_ORIGIN="https://localhost:${https_address##*:}"

"${compose[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt "$artifacts/caddy-root.crt"

java -jar apps/backend/target/tandaan-backend.jar --spring.profiles.active=local >"$artifacts/backend.log" 2>&1 &
backend_pid=$!

(
  cd apps/web
  exec node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port "$TANDAAN_WEB_PORT"
) >"$artifacts/web.log" 2>&1 &
web_pid=$!

wait_for() {
  local pid=$1
  local path=$2
  local attempt

  for ((attempt = 0; attempt < 60; attempt++)); do
    if ! kill -0 "$pid" 2>/dev/null; then
      break
    fi
    if curl --fail --silent --max-time 2 --cacert "$artifacts/caddy-root.crt" \
      "$TANDAAN_PUBLIC_ORIGIN$path" >/dev/null; then
      return
    fi
    sleep 1
  done
  printf 'The smoke-test stack did not serve %s.\n' "$path" >&2
  return 1
}

wait_for "$backend_pid" /api/session
wait_for "$web_pid" /
pnpm --filter @tandaan/web exec playwright test
