#!/usr/bin/env bash
# Start, stop and inspect the local Vault Manager stack:
#   PostgreSQL (Docker), the Spring Boot backend and the React admin UI.
#
# Usage:
#   scripts/vault.sh start [--https]   start everything (HTTP by default, HTTPS with --https)
#   scripts/vault.sh stop              stop the UI, backend and PostgreSQL (data is kept)
#   scripts/vault.sh restart [--https]
#   scripts/vault.sh status
#   scripts/vault.sh logs [backend|frontend]   follow a log (default: backend)
#
# Runtime files (PIDs, logs, mode) live in .run/ at the repository root.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="$ROOT/.run"
LOG_DIR="$RUN_DIR/logs"
BACKEND_PID="$RUN_DIR/backend.pid"
FRONTEND_PID="$RUN_DIR/frontend.pid"
MODE_FILE="$RUN_DIR/mode"
DB_CONTAINER="vault-manager-postgres"
UI_PORT=5173
START_TIMEOUT=${VAULT_START_TIMEOUT:-120}

if [[ -t 1 ]]; then
  G=$'\e[32m' R=$'\e[31m' Y=$'\e[33m' B=$'\e[1m' N=$'\e[0m'
else
  G='' R='' Y='' B='' N=''
fi
info() { echo "${B}==>${N} $*"; }
ok()   { echo "  ${G}✔${N} $*"; }
warn() { echo "  ${Y}!${N} $*"; }
die()  { echo "  ${R}✘${N} $*" >&2; exit 1; }

# ---------- helpers ----------

pid_alive() {   # pid_alive <pidfile>
  [[ -f "$1" ]] && kill -0 "$(cat "$1")" 2>/dev/null
}

port_in_use() {
  ss -ltnH "sport = :$1" 2>/dev/null | grep -q .
}

backend_url() {
  if [[ "$(cat "$MODE_FILE" 2>/dev/null)" == https ]]; then
    echo "https://localhost:8443"
  else
    echo "http://localhost:8080"
  fi
}

ui_url() {
  if [[ "$(cat "$MODE_FILE" 2>/dev/null)" == https ]]; then
    echo "https://localhost:$UI_PORT"
  else
    echo "http://localhost:$UI_PORT"
  fi
}

wait_for() {    # wait_for <description> <command...>
  local what=$1; shift
  local waited=0
  until "$@" >/dev/null 2>&1; do
    if (( waited >= START_TIMEOUT )); then
      return 1
    fi
    sleep 1; waited=$((waited + 1))
  done
}

backend_healthy() {
  curl -sfk "$(backend_url)/actuator/health" | grep -q '"UP"'
}

ui_up() {
  curl -sfk -o /dev/null "$(ui_url)/"
}

db_healthy() {
  [[ "$(docker inspect -f '{{.State.Health.Status}}' "$DB_CONTAINER" 2>/dev/null)" == healthy ]]
}

stop_pid() {    # stop_pid <name> <pidfile>
  local name=$1 file=$2
  if pid_alive "$file"; then
    local pid; pid=$(cat "$file")
    # Each service runs in its own process group (setsid), so this also stops
    # child processes such as the node process started by npm.
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.5
    done
    if kill -0 "$pid" 2>/dev/null; then
      kill -KILL -- "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
      warn "$name did not stop in 10s; killed"
    fi
    ok "$name stopped"
  else
    ok "$name not running"
  fi
  rm -f "$file"
}

# ---------- commands ----------

start() {
  local mode=http
  [[ "${1:-}" == "--https" ]] && mode=https
  [[ -n "${1:-}" && "${1:-}" != "--https" ]] && die "unknown option: $1"

  if pid_alive "$BACKEND_PID" || pid_alive "$FRONTEND_PID"; then
    die "already running ($(cat "$MODE_FILE" 2>/dev/null || echo unknown) mode). Use: $0 restart${1:+ $1}"
  fi
  for p in 8080 8443 $UI_PORT; do
    port_in_use "$p" && die "port $p is already in use by another process"
  done

  command -v docker >/dev/null || die "docker is not installed"
  command -v java   >/dev/null || die "java is not installed"
  command -v npm    >/dev/null || die "npm is not installed"

  mkdir -p "$LOG_DIR"
  echo "$mode" > "$MODE_FILE"

  info "Starting PostgreSQL"
  docker compose -f "$ROOT/docker-compose.yml" up -d >/dev/null 2>&1 || die "docker compose up failed"
  wait_for "PostgreSQL" db_healthy || die "PostgreSQL did not become healthy"
  ok "PostgreSQL ready on localhost:5434"

  if [[ $mode == https && ! -f "$ROOT/certs/dev-cert.pem" ]]; then
    info "Generating a self-signed development certificate"
    "$ROOT/scripts/generate-dev-cert.sh" >/dev/null
    ok "certs/dev-cert.pem created"
  fi

  info "Building backend (only if sources changed)"
  # Maven builds are reproducible (jar mtime is fixed to 1980), so freshness is
  # tracked with a stamp file that records the jar built from the current sources.
  local jar="" stamp="$ROOT/backend/target/.vault-build-stamp"
  [[ -f "$stamp" ]] && jar=$(cat "$stamp")
  if [[ -z "$jar" || ! -f "$jar" ]] \
     || [[ -n "$(find "$ROOT/backend/src/main" "$ROOT/backend/pom.xml" -newer "$stamp" -print -quit)" ]]; then
    (cd "$ROOT/backend" && ./mvnw -q -DskipTests clean package) > "$LOG_DIR/build.log" 2>&1 \
      || die "backend build failed, see $LOG_DIR/build.log"
    jar=$(find "$ROOT/backend/target" -maxdepth 1 -name 'vault-manager-*.jar' ! -name '*plain*' | head -1)
    [[ -n "$jar" ]] || die "build produced no jar, see $LOG_DIR/build.log"
    echo "$jar" > "$stamp"
    ok "built $(basename "$jar")"
  else
    ok "$(basename "$jar") is up to date"
  fi

  info "Starting backend ($mode)"
  # Profile "dev": one-click admin sign-in, no demo application (application-dev.yml); plus "tls" for HTTPS.
  local profile=dev
  [[ $mode == https ]] && profile=dev,tls
  (
    cd "$ROOT/backend"
    SPRING_PROFILES_ACTIVE=$profile setsid java -jar "$jar" > "$LOG_DIR/backend.log" 2>&1 &
    echo $! > "$BACKEND_PID"
  )
  if ! wait_for "backend" backend_healthy; then
    pid_alive "$BACKEND_PID" || die "backend exited, see $LOG_DIR/backend.log"
    die "backend not healthy after ${START_TIMEOUT}s, see $LOG_DIR/backend.log"
  fi
  ok "backend ready on $(backend_url)"

  info "Starting admin UI"
  if [[ ! -d "$ROOT/frontend/node_modules" ]]; then
    (cd "$ROOT/frontend" && npm install --silent) > "$LOG_DIR/npm-install.log" 2>&1 \
      || die "npm install failed, see $LOG_DIR/npm-install.log"
  fi
  local script=dev
  [[ $mode == https ]] && script=dev:https
  (
    cd "$ROOT/frontend"
    VITE_PUBLIC_VAULT_URL=$(backend_url) setsid npm run "$script" -- --port "$UI_PORT" --strictPort \
      > "$LOG_DIR/frontend.log" 2>&1 &
    echo $! > "$FRONTEND_PID"
  )
  if ! wait_for "admin UI" ui_up; then
    pid_alive "$FRONTEND_PID" || die "admin UI exited, see $LOG_DIR/frontend.log"
    die "admin UI not reachable after ${START_TIMEOUT}s, see $LOG_DIR/frontend.log"
  fi
  ok "admin UI ready on $(ui_url)"

  echo
  echo "${B}Vault Manager is running.${N}"
  echo "  Admin UI : $(ui_url)   (admin / Admin@123)"
  echo "  Backend  : $(backend_url)"
  echo "  Logs     : $LOG_DIR"
  [[ $mode == https ]] && echo "  Note     : the dev certificate is self-signed; accept the browser warning once."
  echo "  Stop with: $0 stop"
}

stop() {
  info "Stopping Vault Manager"
  stop_pid "admin UI" "$FRONTEND_PID"
  stop_pid "backend" "$BACKEND_PID"
  if docker ps -q --filter "name=^${DB_CONTAINER}$" | grep -q .; then
    docker compose -f "$ROOT/docker-compose.yml" stop >/dev/null 2>&1
    ok "PostgreSQL stopped (data kept in the vault-pgdata volume)"
  else
    ok "PostgreSQL not running"
  fi
  rm -f "$MODE_FILE"
}

status() {
  local mode; mode=$(cat "$MODE_FILE" 2>/dev/null || echo "stopped")
  echo "${B}Vault Manager status${N} (mode: $mode)"
  if db_healthy; then ok "PostgreSQL   localhost:5434 (healthy)"; else warn "PostgreSQL   not running"; fi
  if pid_alive "$BACKEND_PID"; then
    if backend_healthy; then ok "backend      $(backend_url) (UP, pid $(cat "$BACKEND_PID"))"
    else warn "backend      running (pid $(cat "$BACKEND_PID")) but not healthy yet"; fi
  else
    warn "backend      not running"
  fi
  if pid_alive "$FRONTEND_PID"; then ok "admin UI     $(ui_url) (pid $(cat "$FRONTEND_PID"))"
  else warn "admin UI     not running"; fi
}

logs() {
  local which=${1:-backend}
  [[ $which == backend || $which == frontend ]] || die "logs: expected backend or frontend"
  [[ -f "$LOG_DIR/$which.log" ]] || die "no $which log yet (start the app first)"
  tail -n 50 -f "$LOG_DIR/$which.log"
}

case "${1:-}" in
  start)   shift; start "$@" ;;
  stop)    stop ;;
  restart) shift; stop; echo; start "$@" ;;
  status)  status ;;
  logs)    shift; logs "$@" ;;
  *)
    sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'
    exit 1 ;;
esac
