#!/usr/bin/env bash
# Run the whole Hub stack locally from this checkout, from deploy/compose.yml: PostgreSQL, Redis,
# migrate, the standalone API and the web server, on one HTTPS origin.
# The Compose project and the database are named after this worktree, so parallel worktrees
# keep separate containers, volumes, images and data.
#
#   deploy/local-stack.sh up        build both images from the working tree and start the stack
#   deploy/local-stack.sh validate  check routing, authentication and OIDC discovery through the
#                                   proxy against the running stack
#   deploy/local-stack.sh reset     stop the stack and delete its data (database, Redis, Garage, Caddy CA)
#   deploy/local-stack.sh down      stop the stack and keep its data
#   deploy/local-stack.sh logs      follow every service's logs
#   deploy/local-stack.sh compose   run any docker compose command against the stack
#
# The first `up` writes deploy/local.env (never committed) with fresh secrets, VAPID keys and
# ports that are free at that moment. Mailpit captures local email.
# COMPOSE_PROJECT_NAME overrides the project name.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/.." && pwd)"
env_file="${STACK_ENV:-$here/local.env}"

# The directory name says which worktree; the checksum of its path keeps equal names apart.
slug="$(basename "$root" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | cut -c1-30)"
slug="${slug#-}"
slug="${slug%-}"
checksum="$(printf '%s' "$root" | cksum | cut -d' ' -f1)"
project="${COMPOSE_PROJECT_NAME:-csk-hub-${slug}-${checksum}}"
database="csk_hub_$(printf '%s' "$slug" | tr '-' '_')_${checksum}"

export CSK_HUB_API_IMAGE="${CSK_HUB_API_IMAGE:-${project}-api:local}"
export CSK_HUB_WEB_IMAGE="${CSK_HUB_WEB_IMAGE:-${project}-web:local}"

compose() {
  docker compose \
    --project-name "$project" \
    --file "$here/compose.yml" \
    --file "$here/compose.local.yml" \
    --env-file "$env_file" \
    "$@"
}

# The first port from $1 upwards that nothing on this machine accepts connections on.
free_port() {
  local port="$1"
  while (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; do port=$((port + 1)); done
  echo "$port"
}

env_value() {
  sed -n "s/^$1=//p" "$env_file"
}

write_env() {
  if [[ -f "$env_file" ]]; then
    # Older files predate these. Requests from inside the web container count as from a proxy.
    grep -q '^TRUSTED_PROXIES=' "$env_file" || echo 'TRUSTED_PROXIES=127.0.0.1/32 ::1/128' >>"$env_file"
    grep -q '^MESSAGE_ENCRYPTION_KEYS=' "$env_file" || echo "MESSAGE_ENCRYPTION_KEYS=$(openssl rand -hex 32)" >>"$env_file"
    return
  fi
  local keys app_port db_port
  keys="$(cd "$root/apps/api" && bun -e 'const k = require("web-push").generateVAPIDKeys(); console.log(`${k.publicKey} ${k.privateKey}`)')"
  app_port="$(free_port 8443)"
  db_port="$(free_port 5434)"
  (
    umask 077
    cat >"$env_file" <<EOF
# Written by deploy/local-stack.sh for the local stack only. Delete it, after a reset, to start
# over with new secrets.
APP_PORT=$app_port
DB_PORT=$db_port
SITE_ADDRESS=https://localhost:8443
TRUSTED_PROXIES=127.0.0.1/32 ::1/128
APP_ORIGIN=https://localhost:$app_port
POSTGRES_DB=$database
POSTGRES_PASSWORD=$(openssl rand -hex 16)
POSTGRES_APP_PASSWORD=$(openssl rand -hex 16)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
MESSAGE_ENCRYPTION_KEYS=$(openssl rand -hex 32)
VAPID_PUBLIC_KEY=${keys% *}
VAPID_PRIVATE_KEY=${keys#* }
EOF
  )
  echo "Wrote $env_file."
}

garage() {
  compose exec -T garage /garage "$@"
}

prepare_garage() {
  local node key
  grep -q '^HUB_LOCAL_RPC_SECRET=' "$env_file" || echo "HUB_LOCAL_RPC_SECRET=$(openssl rand -hex 32)" >>"$env_file"
  grep -q '^HUB_LOCAL_ACCESS_KEY_ID=' "$env_file" || echo "HUB_LOCAL_ACCESS_KEY_ID=GK$(openssl rand -hex 12)" >>"$env_file"
  grep -q '^HUB_LOCAL_SECRET_ACCESS_KEY=' "$env_file" || echo "HUB_LOCAL_SECRET_ACCESS_KEY=$(openssl rand -hex 32)" >>"$env_file"
  compose up --detach --wait garage
  node="$(garage node id | cut -d@ -f1)"
  if garage layout show | grep -q 'Current cluster layout version: 0'; then
    garage layout assign -z local -c 1G "$node"
    garage layout apply --version 1
  fi
  key="$(env_value HUB_LOCAL_ACCESS_KEY_ID)"
  garage bucket info csk-hub-local >/dev/null 2>&1 || garage bucket create csk-hub-local
  garage key info "$key" >/dev/null 2>&1 || garage key import --yes -n hub "$key" "$(env_value HUB_LOCAL_SECRET_ACCESS_KEY)" >/dev/null
  garage bucket allow --read --write --key "$key" csk-hub-local >/dev/null
}

require_env() {
  [[ -f "$env_file" ]] || { echo "✖ No $env_file: run '$0 up' first." >&2; exit 1; }
}

case "${1:-}" in
  up)
    write_env
    prepare_garage
    docker build --file "$here/Dockerfile" --target api --tag "$CSK_HUB_API_IMAGE" "$root"
    docker build --file "$here/Dockerfile" --target web --tag "$CSK_HUB_WEB_IMAGE" "$root"
    compose up --detach --wait
    echo "Mailpit inbox: http://$(compose port mailpit 8025)"
    echo "The Hub is running at $(env_value APP_ORIGIN) (Compose project $project)."
    ;;
  validate)
    require_env
    COMPOSE_PROJECT_NAME="$project" STACK_ENV="$env_file" bun "$here/validate-stack.ts"
    ;;
  reset)
    if [[ ! -f "$env_file" ]]; then echo "Nothing to reset."; exit 0; fi
    compose down --volumes --remove-orphans
    ;;
  down)
    if [[ -f "$env_file" ]]; then compose down; fi
    ;;
  logs)
    require_env
    compose logs --follow
    ;;
  compose)
    require_env
    shift
    compose "$@"
    ;;
  *)
    awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0" >&2
    exit 1
    ;;
esac
