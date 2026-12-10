#!/usr/bin/env bash
set -euo pipefail

# Campus Resolve Ledger — Production Backup Script (MySQL + Persistent Uploads)
# Compatible with both Docker Compose and Podman Compose.
# Usage:
#   ENV_FILE=.env.prod BACKUP_DIR=./backups ./scripts/backup-prod.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env.prod}"
BACKUP_ROOT="${BACKUP_DIR:-$REPO_ROOT/backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST_DIR="$BACKUP_ROOT/crl_${TIMESTAMP}"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: Environment file not found: $ENV_FILE" >&2
  exit 1
fi

get_env_val() {
  local key="$1"
  local line
  line="$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)"
  if [ -z "$line" ]; then
    echo ""
    return 0
  fi
  local val="${line#*=}"
  val="${val%$'\r'}"
  if [[ "$val" =~ ^\".*\"$ ]] || [[ "$val" =~ ^\'.*\'$ ]]; then
    val="${val:1:${#val}-2}"
  fi
  echo "$val"
}

DB_NAME="$(get_env_val DB_NAME)"
DB_USER="$(get_env_val DB_USER)"
DB_PASSWORD="$(get_env_val DB_PASSWORD)"
MYSQL_ROOT_PASSWORD="$(get_env_val MYSQL_ROOT_PASSWORD)"
UPLOAD_STORAGE_DIR="$(get_env_val UPLOAD_STORAGE_DIR)"
UPLOAD_STORAGE_DIR="${UPLOAD_STORAGE_DIR:-/var/lib/crl/uploads}"

if [ -z "$DB_NAME" ] || [ -z "$DB_USER" ] || [ -z "$DB_PASSWORD" ]; then
  echo "ERROR: DB_NAME, DB_USER, and DB_PASSWORD must be set in $ENV_FILE" >&2
  exit 1
fi

if [ -z "${COMPOSE_CMD:-}" ]; then
  if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
    COMPOSE_CMD="docker compose"
  elif command -v podman >/dev/null 2>&1; then
    if command -v podman-compose >/dev/null 2>&1; then
      COMPOSE_CMD="podman-compose"
    else
      COMPOSE_CMD="podman compose"
    fi
  else
    echo "ERROR: Neither 'docker compose' nor 'podman compose' is available." >&2
    exit 1
  fi
fi

read -r -a COMPOSE_ARR <<< "$COMPOSE_CMD"
COMPOSE_ARGS=(-f "$REPO_ROOT/docker-compose.yml" --env-file "$ENV_FILE")
if [ -n "${COMPOSE_PROJECT_NAME:-}" ]; then
  COMPOSE_ARGS+=(-p "$COMPOSE_PROJECT_NAME")
fi

EXEC_USER="$DB_USER"
EXEC_PASS="$DB_PASSWORD"
if [ -n "$MYSQL_ROOT_PASSWORD" ]; then
  EXEC_USER="root"
  EXEC_PASS="$MYSQL_ROOT_PASSWORD"
fi

mkdir -p "$DEST_DIR"
chmod 700 "$DEST_DIR" || true

echo "Creating MySQL logical backup (including triggers, routines, events)..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$EXEC_PASS" \
  mysql mysqldump \
    --single-transaction \
    --routines \
    --triggers \
    --events \
    --set-gtid-purged=OFF \
    --default-character-set=utf8mb4 \
    -u"$EXEC_USER" "$DB_NAME" | gzip -c > "$DEST_DIR/database.sql.gz"

echo "Archiving persistent evidence uploads from $UPLOAD_STORAGE_DIR..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  backend tar -czf - -C "$UPLOAD_STORAGE_DIR" . > "$DEST_DIR/uploads.tar.gz"

(
  cd "$DEST_DIR"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum database.sql.gz uploads.tar.gz > SHA256SUMS
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 database.sql.gz uploads.tar.gz > SHA256SUMS
  fi
)

echo "Backup completed: $DEST_DIR"
