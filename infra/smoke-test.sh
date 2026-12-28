#!/usr/bin/env bash
# Starts the whole stack with Docker Compose and uses it the way a person and an agent would.
# Needs only Docker, curl and the free ports 3000, 3001, 8080 and 8443. It works on a separate project name
# and deletes that project's data at the end.
#
#   docker compose build && bash infra/smoke-test.sh

set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=w2a-smoke COMPOSE_PROFILES=https SITE_DOMAIN=localhost
export HTTP_PORT="${HTTP_PORT:-8080}" HTTPS_PORT="${HTTPS_PORT:-8443}" # 80 and 443 are often taken
export ENCRYPTION_KEY="${ENCRYPTION_KEY:-$(head -c 32 /dev/urandom | base64)}"
API=http://localhost:3000 HTTPS="https://localhost:$HTTPS_PORT"
trap 'code=$?; [ "$code" = 0 ] || docker compose logs --no-color --tail 60; docker compose down --volumes --timeout 10 >/dev/null 2>&1; exit "$code"' EXIT

step() { printf '\n== %s\n' "$1"; }
fail() { printf 'FAILED: %s\n' "$1" >&2; exit 1; }
expect() { # expect <text> <description>, reads the answer from stdin
  local answer; answer="$(cat)"
  case "$answer" in *"$1"*) printf 'ok   %s\n' "$2" ;; *) printf '%s\n' "$answer" | head -c 1000 >&2; fail "$2" ;; esac
}
mcp() { # mcp <url> <key> <json-rpc method> <params>
  curl -sSk --max-time 60 "$1" -H "x-mcp-key: $2" -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
    -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"$3\",\"params\":$4}"
}

step "Cold start"
started=$(date +%s)
docker compose up --detach --wait --wait-timeout 180
echo "all services healthy after $(( $(date +%s) - started )) s, image $(docker image inspect website-to-agent:local --format '{{.Size}}' | awk '{printf "%.0f MB", $1 / 1e6}')"

step "Demo data"
seed="$(docker compose exec -T api pnpm --silent seed:demo)"
key() { printf '%s\n' "$seed" | awk -v who="$1" '$1 == who { print $2 }'; }
OWNER="$(key owner)" AGENT="$(key agent)" VISITOR="$(key visitor)"
[ -n "$OWNER" ] && [ -n "$AGENT" ] && [ -n "$VISITOR" ] || fail "seed:demo printed three keys"
docker compose exec -T api pnpm --silent seed:demo | expect "already set up" "a second seed changes nothing"

step "Use it"
curl -sS "$API/app/" | expect '<div id="root">' "the dashboard is served"
mcp http://localhost:3001/mcp "$AGENT" tools/list '{}' | expect search_students "an agent sees the tool"
CALL='{"name":"search_students","arguments":{"student_id":"STU-002"}}'
mcp http://localhost:3001/mcp "$AGENT" tools/call "$CALL" | expect "Diya Patel" "an agent gets the right student"
mcp http://localhost:3001/mcp "$VISITOR" tools/call "$CALL" | expect forbidden "a visitor key cannot run it"
curl -sS -X POST "$API/mcp-check" -H "x-mcp-key: $AGENT" -H 'content-type: application/json' -d '{}' | expect '"connected":true' "the dashboard's connection test works"

site="$(curl -sS "$API/connections" -H "x-mcp-key: $OWNER" | sed 's/.*"id":"\([^"]*\)".*/\1/')"
curl -sS -X POST "$API/connections/$site/sign-in" -H "x-mcp-key: $OWNER" -H 'content-type: application/json' -d '{"username":"demo","password":"demo123","path":"/"}' | expect '"ok":true' "a sign-in is encrypted and saved"
mcp http://localhost:3001/mcp "$AGENT" tools/call "$CALL" | expect "Diya Patel" "the saved sign-in works"

step "Production rules"
curl -sS "$API/workflows" -H 'x-tenant-id: demo' | expect unauthorized "the development header is off"
add() { curl -sS -X POST "$API/connections" -H "x-mcp-key: $OWNER" -H 'content-type: application/json' -d "{\"baseUrl\":\"$1\"}"; }
add http://localhost:3001 | expect "cannot be connected" "websites on the server are refused"
add http://mcp:3001 | expect "must use https" "other containers are refused"
docker compose exec -T api sh -c 'id -u; touch /app/x 2>/dev/null || echo read-only; ls -a /app | grep -x .env || echo no-env' | tr '\n' ' ' | expect "1000 read-only no-env" "not root, read-only, no .env in the image"

step "HTTPS on one address"
curl -sSk --retry 10 --retry-all-errors --retry-delay 1 "$HTTPS/ready" | expect '"ok":true' "the API answers over https"
mcp "$HTTPS/mcp" "$AGENT" tools/list '{}' | expect search_students "the MCP server answers over https"
curl -sSkI "$HTTPS/app/" | tr 'A-Z' 'a-z' | expect "strict-transport-security" "browsers are told to stay on https"
curl -sSI "http://localhost:$HTTP_PORT/app/" | expect "https://localhost/app/" "http is sent to https"

step "Backup and restore"
backup="$(docker compose exec -T backup sh -c 'ls /backups/app-*.db | tail -n 1')"
docker compose exec -T backup pnpm --silent backup | expect "Backup written to $backup" "a backup is written while everything runs"
curl -sS -X POST "$API/mcp-keys" -H "x-mcp-key: $OWNER" -H 'content-type: application/json' -d '{"name":"made-after-the-backup","role":"viewer"}' | expect plaintext "something changes after the backup"
docker compose stop --timeout 40 api mcp backup
docker compose run --rm -T --no-deps backup pnpm --silent restore "$backup" | expect "Restored /data/app.db" "the backup is restored"
docker compose up --detach --wait --wait-timeout 120
keys="$(curl -sS "$API/mcp-keys" -H "x-mcp-key: $OWNER")"
printf '%s' "$keys" | expect demo-agent "the restored data is there"
case "$keys" in *made-after-the-backup*) fail "the later change is gone after the restore" ;; esac

step "Logs"
logs="$(docker compose logs --no-color)"
for secret in "$OWNER" "$AGENT" "$VISITOR" "$ENCRYPTION_KEY"; do
  case "$logs" in *"$secret"*) fail "no keys in the logs" ;; esac
done
echo "ok   no keys in the logs"

printf '\nAll checks passed.\n'
