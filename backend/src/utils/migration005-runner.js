import fs from 'fs';
import path from 'path';
import { LifecyclePolicyService } from '../services/lifecycle-policy.service.js';

const FORBIDDEN_DATABASES = new Set(['campus_resolve_ledger', 'campus_resolve_ledger_crl']);
const ALLOWED_REHEARSAL_DATABASES = new Set(['campus_resolve_ledger_crl_restore_test']);

/**
 * Validates environment & safety gates without logging or returning secrets.
 */
export function validateMigration005Config(env = process.env) {
  if (String(env.ALLOW_MIGRATION_005 || '').trim().toLowerCase() !== 'true') {
    throw new Error('[Migration 005 Guard] Explicit authorization required: set ALLOW_MIGRATION_005=true.');
  }

  if (String(env.MIGRATION_005_BACKUP_CONFIRMED || '').trim().toLowerCase() !== 'true') {
    throw new Error('[Migration 005 Guard] Backup confirmation required: set MIGRATION_005_BACKUP_CONFIRMED=true after verifying a snapshot.');
  }

  const dbName = String(env.DB_NAME || '').trim();
  if (!dbName) {
    throw new Error('[Migration 005 Guard] DB_NAME is required (never falls back silently).');
  }
  const normalizedDb = dbName.toLowerCase();
  if (FORBIDDEN_DATABASES.has(normalizedDb)) {
    throw new Error(`[Migration 005 Guard] Refusing to run against protected database '${dbName}'.`);
  }
  if (!ALLOWED_REHEARSAL_DATABASES.has(normalizedDb)) {
    throw new Error(
      `[Migration 005 Guard] Rehearsal stage restricts DB_NAME to 'campus_resolve_ledger_crl_restore_test' (rejected '${dbName}').`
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
    throw new Error(`[Migration 005 Guard] Missing required database configuration: ${missing.join(', ')}.`);
  }

  return {
    host: dbHost,
    port: parseInt(env.DB_PORT, 10) || 3306,
    user: dbUser,
    password: dbPassword,
    database: dbName
  };
}

/**
 * Inspects INFORMATION_SCHEMA on an active connection and returns Migration 005 state.
 */
export async function collectAndInspectMigration005State(conn, dbName) {
  const [resColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'resolutions'`,
    [dbName]
  );
  const [compColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'complaints'`,
    [dbName]
  );
  const [verifColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'resolution_verifications'`,
    [dbName]
  );
  const [tablesRows] = await conn.query(
    `SELECT TABLE_NAME
     FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'complaint_verification_history'`,
    [dbName]
  );
  const [constraintsRows] = await conn.query(
    `SELECT TABLE_NAME, CONSTRAINT_NAME, CONSTRAINT_TYPE
     FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('complaints', 'complaint_verification_history', 'resolution_verifications')`,
    [dbName]
  );
  const [fkRows] = await conn.query(
    `SELECT TABLE_NAME, CONSTRAINT_NAME, DELETE_RULE, UPDATE_RULE
     FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
     WHERE CONSTRAINT_SCHEMA = ? AND TABLE_NAME IN ('complaints', 'complaint_verification_history')`,
    [dbName]
  );
  const [indexRows] = await conn.query(
    `SELECT TABLE_NAME, INDEX_NAME
     FROM INFORMATION_SCHEMA.STATISTICS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('resolutions', 'resolution_verifications')`,
    [dbName]
  );
  const [triggerRows] = await conn.query(
    `SELECT TRIGGER_NAME AS trigger_name, EVENT_OBJECT_TABLE AS event_object_table,
            ACTION_TIMING AS action_timing, EVENT_MANIPULATION AS event_manipulation,
            ACTION_STATEMENT AS action_statement
     FROM INFORMATION_SCHEMA.TRIGGERS
     WHERE TRIGGER_SCHEMA = ? AND TRIGGER_NAME IN ('trg_cvh_no_update', 'trg_cvh_no_delete')`,
    [dbName]
  );

  const statusCol = (compColsRows || []).find((r) => r.COLUMN_NAME === 'status');
  const statusEnumMatch = statusCol?.COLUMN_TYPE
    ? [...String(statusCol.COLUMN_TYPE).matchAll(/'([^']+)'/g)].map((m) => m[1])
    : [];

  const state = LifecyclePolicyService.inspectMigration005State({
    baselineResolutionCols: (resColsRows || []).map((r) => r.COLUMN_NAME),
    complaintsStatusEnum: statusEnumMatch,
    complaintCols: (compColsRows || []).map((r) => r.COLUMN_NAME),
    complaintFks: (constraintsRows || [])
      .filter((r) => r.TABLE_NAME === 'complaints' && r.CONSTRAINT_TYPE === 'FOREIGN KEY')
      .map((r) => r.CONSTRAINT_NAME),
    resolutionCols: (resColsRows || []).map((r) => r.COLUMN_NAME),
    resolutionIndexes: (indexRows || []).filter((r) => r.TABLE_NAME === 'resolutions').map((r) => r.INDEX_NAME),
    verifCols: (verifColsRows || []).map((r) => r.COLUMN_NAME),
    verifIndexes: (indexRows || [])
      .filter((r) => r.TABLE_NAME === 'resolution_verifications')
      .map((r) => r.INDEX_NAME),
    verifConstraints: (constraintsRows || [])
      .filter((r) => r.TABLE_NAME === 'resolution_verifications' && r.CONSTRAINT_TYPE === 'CHECK')
      .map((r) => r.CONSTRAINT_NAME),
    tables: (tablesRows || []).map((r) => r.TABLE_NAME),
    historyConstraints: (constraintsRows || [])
      .filter((r) => r.TABLE_NAME === 'complaint_verification_history' && r.CONSTRAINT_TYPE === 'CHECK')
      .map((r) => r.CONSTRAINT_NAME),
    historyFks: (fkRows || [])
      .filter((r) => r.TABLE_NAME === 'complaint_verification_history')
      .map((r) => ({
        constraint_name: r.CONSTRAINT_NAME,
        delete_rule: r.DELETE_RULE,
        update_rule: r.UPDATE_RULE
      })),
    triggers: triggerRows || []
  });

  if (
    state?.status === 'partially_applied' &&
    state?.missing?.historyTriggers === true &&
    (!triggerRows || triggerRows.length === 0)
  ) {
    try {
      const [grantRows] = await conn.query('SHOW GRANTS FOR CURRENT_USER()');
      const grantStrings = (grantRows || []).map((row) => String(Object.values(row)[0] || ''));
      if (grantStrings.length > 0) {
        const escapedDb = String(dbName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const triggerGrantPattern = new RegExp(
          `GRANT\\s+.*\\b(TRIGGER|ALL PRIVILEGES)\\b.*\\s+ON\\s+(\\*\\.\\*|\\\`?${escapedDb}\\\`?\\.\\*)`,
          'i'
        );
        const hasTriggerPrivilege = grantStrings.some((g) => triggerGrantPattern.test(g));
        if (!hasTriggerPrivilege) {
          return {
            ...state,
            triggerVisibilityRestricted: true,
            triggerVisibilityReason: `Current MySQL account lacks TRIGGER privilege on '${dbName}'; MySQL 8.0 hides INFORMATION_SCHEMA.TRIGGERS metadata without TRIGGER privilege.`
          };
        }
      }
    } catch {
      // Ignore SHOW GRANTS errors on mocks or restricted environments
    }
  }

  return state;
}

/**
 * Guarded Migration 005 Runner (supports mocked connections in unit tests).
 */
export async function runMigration005({
  env = process.env,
  connect = null,
  sqlFilePath = path.resolve(process.cwd(), 'migrations/005_lifecycle_triage_and_dual_confirmation.sql'),
  logger = console
} = {}) {
  const dbCfg = validateMigration005Config(env);
  if (typeof connect !== 'function') {
    throw new Error('[Migration 005 Guard] Database connector function is required.');
  }

  logger.info(`[Migration 005] Target database: ${dbCfg.database} (host: ${dbCfg.host}, user: ${dbCfg.user})`);

  const conn = await connect({
    host: dbCfg.host,
    port: dbCfg.port,
    user: dbCfg.user,
    password: dbCfg.password,
    database: dbCfg.database,
    multipleStatements: false
  });

  try {
    const [verRows] = await conn.query('SELECT VERSION() AS version');
    const versionStr = verRows?.[0]?.version || '';
    LifecyclePolicyService.assertMySqlVersionSupportsCheck(versionStr);

    const preState = await collectAndInspectMigration005State(conn, dbCfg.database);
    if (preState.status !== 'clean_unapplied') {
      throw new Error(
        `[Migration 005 Guard] Preflight aborted: expected 'clean_unapplied', found '${preState.status}'. Details: ${JSON.stringify(preState)}`
      );
    }

    const [ambigRows] = await conn.query(
      `SELECT complaint_id, submitted_at, COUNT(*) AS cnt
       FROM resolutions
       GROUP BY complaint_id, submitted_at
       HAVING cnt > 1
       LIMIT 5`
    );
    if (ambigRows && ambigRows.length > 0) {
      throw new Error(
        `[Migration 005 Guard] Ambiguous resolution timestamps detected (${ambigRows.length} group(s)). Manual reconciliation required.`
      );
    }

    const sql = fs.readFileSync(sqlFilePath, 'utf8');
    const execResult = await LifecyclePolicyService.executeMigrationStatements(conn, sql, {
      versionString: versionStr,
      inspectState: preState
    });

    const postState = await collectAndInspectMigration005State(conn, dbCfg.database);
    if (postState.status !== 'applied') {
      throw new Error(
        `[Migration 005 Guard] Postflight verification failed: expected 'applied', found '${postState.status}'. Details: ${JSON.stringify(postState)}`
      );
    }

    logger.info(`[Migration 005] Completed ${execResult.executedCount} statements and verified 'applied' state.`);
    return {
      database: dbCfg.database,
      executedCount: execResult.executedCount,
      postState
    };
  } finally {
    if (typeof conn.end === 'function') {
      await conn.end();
    }
  }
}
