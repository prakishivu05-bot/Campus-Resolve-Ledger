import fs from 'fs';
import { splitSqlStatements, collectAndInspectMigration006State } from './migration006-runner.js';

const FORBIDDEN_DATABASES = new Set([
  'campus_resolve_ledger',
  'campus_resolve_ledger_crl',
  'eventsphere_db'
]);
const ALLOWED_REHEARSAL_DATABASES = new Set(['campus_resolve_ledger_crl_restore_test']);

const REQUIRED_HISTORY_STATUSES = [
  'submitted',
  'clarification_requested',
  'admin_verified',
  'hod_verified',
  'management_pending',
  'management_approved',
  'management_rejected',
  'management_clarification',
  'under_review',
  'assigned',
  'in_progress',
  'awaiting_verification',
  'reopened',
  'resolved',
  'closed',
  'rejected'
];

export function validateMigration007Config(env = process.env) {
  if (String(env.ALLOW_MIGRATION_007 || '').trim().toLowerCase() !== 'true') {
    throw new Error('[Migration 007 Guard] Explicit authorization required: set ALLOW_MIGRATION_007=true.');
  }

  if (String(env.MIGRATION_007_BACKUP_CONFIRMED || '').trim().toLowerCase() !== 'true') {
    throw new Error(
      '[Migration 007 Guard] Backup confirmation required: set MIGRATION_007_BACKUP_CONFIRMED=true after verifying snapshot.'
    );
  }

  const dbName = String(env.DB_NAME || '').trim();
  if (!dbName) {
    throw new Error('[Migration 007 Guard] DB_NAME is required.');
  }

  const normalizedDb = dbName.toLowerCase();
  if (FORBIDDEN_DATABASES.has(normalizedDb)) {
    throw new Error(`[Migration 007 Guard] Refusing to run against protected database '${dbName}'.`);
  }

  if (!ALLOWED_REHEARSAL_DATABASES.has(normalizedDb)) {
    throw new Error(
      `[Migration 007 Guard] Restricts DB_NAME to 'campus_resolve_ledger_crl_restore_test' (received '${dbName}').`
    );
  }

  const dbHost = String(env.DB_HOST || '').trim();
  const dbUser = String(env.DB_MIGRATOR_USER || env.DB_USER || '').trim();
  const dbPassword = String(env.DB_MIGRATOR_PASSWORD || env.DB_PASSWORD || '');

  const missing = [];
  if (!dbHost) missing.push('DB_HOST');
  if (!dbUser) missing.push('DB_MIGRATOR_USER/DB_USER');
  if (!dbPassword) missing.push('DB_MIGRATOR_PASSWORD/DB_PASSWORD');
  if (missing.length > 0) {
    throw new Error(`[Migration 007 Guard] Missing required database configuration: ${missing.join(', ')}.`);
  }

  return {
    host: dbHost,
    port: parseInt(env.DB_PORT, 10) || 3306,
    user: dbUser,
    password: dbPassword,
    database: dbName
  };
}

function parseEnumSet(columnType) {
  if (!columnType) return new Set();
  return new Set([...String(columnType).matchAll(/'([^']+)'/g)].map((m) => m[1]));
}

export async function collectAndInspectMigration007State(
  conn,
  dbName,
  { inspectMigration006 = collectAndInspectMigration006State } = {}
) {
  const m6 = await inspectMigration006(conn, dbName);

  const [histColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'complaint_status_history'`,
    [dbName]
  );

  const [compColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE, COLUMN_DEFAULT
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'complaints' AND COLUMN_NAME = 'is_confidential'`,
    [dbName]
  );

  const prevCol = (histColsRows || []).find((r) => r.COLUMN_NAME === 'previous_status');
  const newCol = (histColsRows || []).find((r) => r.COLUMN_NAME === 'new_status');
  const prevEnum = parseEnumSet(prevCol?.COLUMN_TYPE);
  const newEnum = parseEnumSet(newCol?.COLUMN_TYPE);

  const hasAllPrevStatuses = REQUIRED_HISTORY_STATUSES.every((s) => prevEnum.has(s));
  const hasAllNewStatuses = REQUIRED_HISTORY_STATUSES.every((s) => newEnum.has(s));
  const hasConfidentialColumn = Array.isArray(compColsRows) && compColsRows.length === 1;

  let state = 'partially_applied';
  if (!hasAllPrevStatuses && !hasAllNewStatuses && !hasConfidentialColumn) {
    state = 'clean_unapplied';
  } else if (hasAllPrevStatuses && hasAllNewStatuses && hasConfidentialColumn) {
    state = 'applied';
  }

  return {
    state,
    migration006State: m6?.status,
    hasAllPrevStatuses,
    hasAllNewStatuses,
    hasConfidentialColumn
  };
}

export async function runMigration007({
  env = process.env,
  connect,
  sqlFilePath,
  logger = console,
  inspectMigration006 = collectAndInspectMigration006State
} = {}) {
  const dbConfig = validateMigration007Config(env);
  const sqlContent = fs.readFileSync(sqlFilePath, 'utf8');
  const statements = splitSqlStatements(sqlContent);
  if (statements.length !== 2) {
    throw new Error(`[Migration 007 Guard] Expected 2 SQL statements, found ${statements.length}.`);
  }

  const conn = await connect(dbConfig);
  try {
    const [verRows] = await conn.query('SELECT VERSION() AS version');
    const version = String(verRows?.[0]?.version || '');
    logger.log(`[Migration 007] Target DB '${dbConfig.database}', MySQL version '${version}'.`);

    const pre = await collectAndInspectMigration007State(conn, dbConfig.database, { inspectMigration006 });
    if (pre.migration006State !== 'applied') {
      throw new Error(
        `[Migration 007 Guard] Migration 006 must be applied first (current state: ${pre.migration006State}).`
      );
    }
    if (pre.state === 'applied') {
      throw new Error('[Migration 007 Guard] Migration 007 is already applied.');
    }

    for (let i = 0; i < statements.length; i++) {
      await conn.query(statements[i]);
      logger.log(`[Migration 007] Executed statement ${i + 1}/${statements.length}.`);
    }

    const post = await collectAndInspectMigration007State(conn, dbConfig.database, { inspectMigration006 });
    if (post.state !== 'applied') {
      throw new Error('[Migration 007 Postflight] Verification failed after execution.');
    }

    logger.log('[Migration 007] Successfully applied and verified.');
    return { applied: true, state: post.state };
  } finally {
    await conn.end();
  }
}
