#!/usr/bin/env bash
set -euo pipefail

# Campus Resolve Ledger — Explicit Production Migration Runner (001-008)
# Compatible with both Docker Compose and Podman Compose.
# Usage:
#   ENV_FILE=.env.prod ./scripts/migrate-prod.sh
#   COMPOSE_CMD="podman compose" ENV_FILE=.env.prod ./scripts/migrate-prod.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="${ENV_FILE:-$REPO_ROOT/.env.prod}"
MIGRATIONS_DIR="$REPO_ROOT/backend/migrations"

if [ ! -f "$ENV_FILE" ]; then
  echo "ERROR: Environment file not found: $ENV_FILE" >&2
  exit 1
fi

# Read a single key from ENV_FILE without executing arbitrary shell code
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
  # Strip optional surrounding single/double quotes
  if [[ "$val" =~ ^\".*\"$ ]] || [[ "$val" =~ ^\'.*\'$ ]]; then
    val="${val:1:${#val}-2}"
  fi
  echo "$val"
}

DB_NAME="$(get_env_val DB_NAME)"
DB_USER="$(get_env_val DB_USER)"
DB_PASSWORD="$(get_env_val DB_PASSWORD)"
MYSQL_ROOT_PASSWORD="$(get_env_val MYSQL_ROOT_PASSWORD)"

if [ -z "$DB_NAME" ] || [ -z "$DB_USER" ] || [ -z "$DB_PASSWORD" ]; then
  echo "ERROR: DB_NAME, DB_USER, and DB_PASSWORD must be set in $ENV_FILE" >&2
  exit 1
fi

# Safety guard against protected / system databases
case "$DB_NAME" in
  campus_resolve_ledger|campus_resolve_ledger_crl|campus_resolve_ledger_crl_restore_test|eventsphere_db|mysql|information_schema|performance_schema|sys)
    echo "ERROR: Refusing to run migrations against protected/system database: $DB_NAME" >&2
    exit 1
    ;;
esac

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

# Use root if MYSQL_ROOT_PASSWORD is provided (recommended for DDL + TRIGGER creation in MySQL 8),
# otherwise fall back to DB_USER.
EXEC_USER="$DB_USER"
EXEC_PASS="$DB_PASSWORD"
if [ -n "$MYSQL_ROOT_PASSWORD" ]; then
  EXEC_USER="root"
  EXEC_PASS="$MYSQL_ROOT_PASSWORD"
fi

echo "Checking MySQL service readiness for database '$DB_NAME'..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$EXEC_PASS" \
  mysql mysql -u"$EXEC_USER" -e "SELECT DATABASE();" "$DB_NAME" >/dev/null

MIGRATION_FILES=(
  "001_initial_schema.sql"
  "002_seed_reference_data.sql"
  "003_add_student_identifier_unique.sql"
  "004_escalation_and_reminders.sql"
  "005_lifecycle_triage_and_dual_confirmation.sql"
  "006_six_role_workflow_and_management_routing.sql"
  "007_status_history_enum_and_confidentiality.sql"
  "008_phase2_enhancements.sql"
)

for fname in "${MIGRATION_FILES[@]}"; do
  fpath="$MIGRATIONS_DIR/$fname"
  if [ ! -f "$fpath" ]; then
    echo "ERROR: Missing migration file: $fpath" >&2
    exit 1
  fi
  echo "Applying migration: $fname ..."
  "${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
    -e MYSQL_PWD="$EXEC_PASS" \
    mysql mysql --default-character-set=utf8mb4 -u"$EXEC_USER" "$DB_NAME" < "$fpath"
done

echo "Verifying post-migration schema state..."
"${COMPOSE_ARR[@]}" "${COMPOSE_ARGS[@]}" exec -T \
  -e MYSQL_PWD="$EXEC_PASS" \
  mysql mysql -N -B -u"$EXEC_USER" "$DB_NAME" -e "
    SELECT CONCAT('tables=', COUNT(*)) FROM information_schema.tables WHERE table_schema = DATABASE();
    SELECT CONCAT('roles=', COUNT(*)) FROM roles;
    SELECT CONCAT('triggers=', COUNT(*)) FROM information_schema.triggers
      WHERE trigger_schema = DATABASE()
        AND trigger_name IN ('trg_cvh_no_update', 'trg_cvh_no_delete');
  "

echo "Migrations 001-008 completed successfully on '$DB_NAME'."
