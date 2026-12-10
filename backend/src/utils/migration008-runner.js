import fs from 'fs';
import { splitSqlStatements } from './migration006-runner.js';
import { collectAndInspectMigration005State } from './migration005-runner.js';
import { collectAndInspectMigration007State } from './migration007-runner.js';

const FORBIDDEN_DATABASES = new Set([
  'campus_resolve_ledger',
  'campus_resolve_ledger_crl',
  'eventsphere_db'
]);
const ALLOWED_ISOLATED_DATABASES = new Set(['campus_resolve_ledger_crl_restore_test']);

export const MIGRATION_008_TABLES = Object.freeze([
  'external_departments',
  'external_referrals',
  'complaint_reopen_cycles',
  'complaint_journey_events',
  'complaint_cluster_groups',
  'complaint_cluster_members',
  'complaint_priority_history',
  'deadline_delay_justifications'
]);

export function validateMigration008Config(env = process.env) {
  if (String(env.ALLOW_MIGRATION_008 || '').trim().toLowerCase() !== 'true') {
    throw new Error('[Migration 008 Guard] Explicit authorization required: set ALLOW_MIGRATION_008=true.');
  }

  if (String(env.MIGRATION_008_BACKUP_CONFIRMED || '').trim().toLowerCase() !== 'true') {
    throw new Error(
      '[Migration 008 Guard] Backup confirmation required: set MIGRATION_008_BACKUP_CONFIRMED=true after verifying snapshot.'
    );
  }

  const dbName = String(env.DB_NAME || '').trim();
  if (!dbName) {
    throw new Error('[Migration 008 Guard] DB_NAME is required.');
  }

  const normalizedDb = dbName.toLowerCase();
  if (FORBIDDEN_DATABASES.has(normalizedDb)) {
    throw new Error(`[Migration 008 Guard] Refusing to run against protected database '${dbName}'.`);
  }

  if (!ALLOWED_ISOLATED_DATABASES.has(normalizedDb)) {
    throw new Error(
      `[Migration 008 Guard] Restricts DB_NAME to 'campus_resolve_ledger_crl_restore_test' (received '${dbName}').`
    );
  }

  const dbHost = String(env.DB_HOST || '').trim();
  const dbUser = String(env.DB_USER || '').trim();
  const dbPassword = String(env.DB_PASSWORD || '');

  const missing = [];
  if (!dbHost) missing.push('DB_HOST');
  if (!dbUser) missing.push('DB_USER');
  if (!dbPassword) missing.push('DB_PASSWORD');
  if (missing.length > 0) {
    throw new Error(`[Migration 008 Guard] Missing required database configuration: ${missing.join(', ')}.`);
  }

  return {
    host: dbHost,
    port: parseInt(env.DB_PORT, 10) || 3306,
    user: dbUser,
    password: dbPassword,
    database: dbName
  };
}

export async function collectAndInspectMigration008State(
  conn,
  dbName,
  {
    inspectMigration005 = collectAndInspectMigration005State,
    inspectMigration007 = collectAndInspectMigration007State
  } = {}
) {
  const m5 = await inspectMigration005(conn, dbName);
  const m7 = await inspectMigration007(conn, dbName);

  const [tableRows] = await conn.query(
    `SELECT TABLE_NAME
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (?)`,
    [dbName, MIGRATION_008_TABLES]
  );

  const existingTables = new Set((tableRows || []).map((r) => r.TABLE_NAME));
  const presentCount = MIGRATION_008_TABLES.filter((t) => existingTables.has(t)).length;

  let state = 'partially_applied';
  if (presentCount === 0) {
    state = 'clean_unapplied';
  } else if (presentCount === MIGRATION_008_TABLES.length) {
    state = 'applied';
  }

  return {
    state,
    migration005State: m5?.status,
    migration005Details: m5,
    migration007State: m7?.state,
    migration006State: m7?.migration006State,
    existingTables: [...existingTables],
    missingTables: MIGRATION_008_TABLES.filter((t) => !existingTables.has(t))
  };
}

export async function runMigration008({
  env = process.env,
  connect,
  sqlFilePath,
  logger = console,
  inspectMigration005 = collectAndInspectMigration005State,
  inspectMigration007 = collectAndInspectMigration007State
} = {}) {
  const dbConfig = validateMigration008Config(env);
  const sqlContent = fs.readFileSync(sqlFilePath, 'utf8');
  const statements = splitSqlStatements(sqlContent);
  if (statements.length !== MIGRATION_008_TABLES.length) {
    throw new Error(
      `[Migration 008 Guard] Expected ${MIGRATION_008_TABLES.length} CREATE TABLE statements, found ${statements.length}.`
    );
  }

  const conn = await connect(dbConfig);
  try {
    const [dbRows] = await conn.query('SELECT DATABASE() AS db, VERSION() AS version');
    const activeDb = String(dbRows?.[0]?.db || '').trim();
    const version = String(dbRows?.[0]?.version || '');
    if (activeDb.toLowerCase() !== 'campus_resolve_ledger_crl_restore_test') {
      throw new Error(
        `[Migration 008 Guard] Connected database mismatch: expected 'campus_resolve_ledger_crl_restore_test', got '${activeDb}'.`
      );
    }
    logger.log(`[Migration 008] Target DB '${activeDb}', MySQL version '${version}'.`);

    const pre = await collectAndInspectMigration008State(conn, activeDb, {
      inspectMigration005,
      inspectMigration007
    });
    if (pre.migration005State !== 'applied') {
      if (pre.migration005Details?.triggerVisibilityRestricted) {
        throw new Error(
          `[Migration 008 Guard] Blocked: ${pre.migration005Details.triggerVisibilityReason} Run preflight/migration with an authorized account that has TRIGGER privilege, or have a MySQL administrator verify trg_cvh_no_update and trg_cvh_no_delete directly.`
        );
      }
      throw new Error(
        `[Migration 008 Guard] Migration 005 must be fully applied first (current 005 state: ${pre.migration005State}). Details: ${JSON.stringify(pre.migration005Details)}`
      );
    }
    if (pre.migration007State !== 'applied') {
      throw new Error(
        `[Migration 008 Guard] Migration 007 (and 005-006) must be applied first (current 007 state: ${pre.migration007State}).`
      );
    }
    if (pre.state === 'applied') {
      throw new Error('[Migration 008 Guard] Migration 008 is already applied.');
    }
    if (pre.state === 'partially_applied') {
      throw new Error(
        `[Migration 008 Guard] Unexpected partial schema state. Existing: [${pre.existingTables.join(', ')}], Missing: [${pre.missingTables.join(', ')}].`
      );
    }

    // Note: MySQL DDL (CREATE TABLE IF NOT EXISTS) issues an implicit commit per statement
    // and cannot be rolled back by ROLLBACK. Statements are ordered by FK dependencies and are idempotent.
    for (let i = 0; i < statements.length; i++) {
      await conn.query(statements[i]);
      logger.log(`[Migration 008] Executed statement ${i + 1}/${statements.length}.`);
    }

    const post = await collectAndInspectMigration008State(conn, activeDb, {
      inspectMigration005,
      inspectMigration007
    });
    if (post.state !== 'applied') {
      throw new Error('[Migration 008 Postflight] Verification failed after execution.');
    }

    logger.log('[Migration 008] Successfully applied and verified.');
    return { applied: true, state: post.state, tables: post.existingTables };
  } finally {
    await conn.end();
  }
}
