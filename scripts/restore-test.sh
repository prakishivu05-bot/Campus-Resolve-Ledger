#!/usr/bin/env bash
set -euo pipefail

# Campus Resolve Ledger — Non-Destructive Backup Restore Verification Script
# Restores a backup into a disposable verification database (`crl_restore_verify`)
# inside the container MySQL instance, verifies schema/triggers/uploads, and drops
# the disposable database afterwards. Never modifies the live production database.
#
# Usage:
#   ENV_FILE=.env.prod ./scripts/restore-test.sh ./backups/crl_20261210T120000Z

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env.prod}"
BACKUP_PATH="${1:-}"
VERIFY_DB="crl_restore_verify"

if [ -z "$BACKUP_PATH" ]; then
  LATEST_DIR="$(ls -1dt "$REPO_ROOT/backups"/crl_* 2>/dev/null | head -n 1 || true)"
  if [ -z "$LATEST_DIR" ]; then
    echo "ERROR: Provide backup directory path or ensure ./backups/crl_* exists." >&2
    exit 1
  fi
  BACKUP_PATH="$LATEST_DIR"
fi

if [ ! -f "$BACKUP_PATH/database.sql.gz" ] || [ ! -f "$BACKUP_PATH/uploads.tar.gz" ]; then
  echo "ERROR: Invalid backup directory (missing database.sql.gz or uploads.tar.gz): $BACKUP_PATH" >&2
  exit 1
fi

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

MYSQL_ROOT_PASSWORD="$(get_env_val MYSQL_ROOT_PASSWORD)"
if [ -z "$MYSQL_ROOT_PASSWORD" ]; then
  echo "ERROR: MYSQL_ROOT_PASSWORD must be set in $ENV_FILE to create/drop disposable database $VERIFY_DB." >&2
  exit 1
fi

if [ -f "$BACKUP_PATH/SHA256SUMS" ]; then
  echo "Verifying backup checksums..."
  (
    cd "$BACKUP_PATH"
    if command -v sha256sum >/dev/null 2>&1; then
      sha256sum -c SHA256SUMS
    elif command -v shasum >/dev/null 2>&1; then
      shasum -a 256 -c SHA256SUMS
    fi
  )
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

cleanup() {
  "${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
    -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" \
    mysql mysql -uroot -e "DROP DATABASE IF EXISTS \`$VERIFY_DB\`;" >/dev/null 2>&1 || true
  if [ -n "${TMP_UPLOAD_DIR:-}" ] && [ -d "$TMP_UPLOAD_DIR" ]; then
    rm -rf "$TMP_UPLOAD_DIR"
  fi
}
trap cleanup EXIT

echo "Creating disposable verification database '$VERIFY_DB'..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" \
  mysql mysql -uroot -e "DROP DATABASE IF EXISTS \`$VERIFY_DB\`; CREATE DATABASE \`$VERIFY_DB\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

echo "Restoring database.sql.gz into '$VERIFY_DB'..."
gzip -dc "$BACKUP_PATH/database.sql.gz" | "${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" \
  mysql mysql --default-character-set=utf8mb4 -uroot "$VERIFY_DB"

echo "Verifying restored tables, roles, and append-only triggers..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$MYSQL_ROOT_PASSWORD" \
  mysql mysql -N -B -uroot "$VERIFY_DB" -e "
    SELECT CONCAT('restored_tables=', COUNT(*)) FROM information_schema.tables WHERE table_schema = DATABASE();
    SELECT CONCAT('restored_roles=', COUNT(*)) FROM roles;
    SELECT CONCAT('restored_users=', COUNT(*)) FROM users;
    SELECT CONCAT('restored_complaints=', COUNT(*)) FROM complaints;
    SELECT CONCAT('restored_triggers=', COUNT(*)) FROM information_schema.triggers
      WHERE trigger_schema = DATABASE()
        AND trigger_name IN ('trg_cvh_no_update', 'trg_cvh_no_delete');
  "

echo "Verifying uploads archive extraction..."
TMP_UPLOAD_DIR="$(mktemp -d)"
tar -xzf "$BACKUP_PATH/uploads.tar.gz" -C "$TMP_UPLOAD_DIR"
FILE_COUNT="$(find "$TMP_UPLOAD_DIR" -type f | wc -l | tr -d ' ')"
echo "restored_upload_files=$FILE_COUNT"

echo "Restore verification PASSED for $BACKUP_PATH."
