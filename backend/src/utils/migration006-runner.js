import fs from 'fs';
import path from 'path';
import { LifecyclePolicyService } from '../services/lifecycle-policy.service.js';
import { collectAndInspectMigration005State } from './migration005-runner.js';

const FORBIDDEN_DATABASES = new Set(['campus_resolve_ledger', 'campus_resolve_ledger_crl']);
const ALLOWED_REHEARSAL_DATABASES = new Set(['campus_resolve_ledger_crl_restore_test']);

/**
 * Validates environment & safety gates for Migration 006 rehearsal without logging secrets.
 */
export function validateMigration006Config(env = process.env) {
  if (String(env.ALLOW_MIGRATION_006 || '').trim().toLowerCase() !== 'true') {
    throw new Error('[Migration 006 Guard] Explicit authorization required: set ALLOW_MIGRATION_006=true.');
  }

  if (String(env.MIGRATION_006_BACKUP_CONFIRMED || '').trim().toLowerCase() !== 'true') {
    throw new Error(
      '[Migration 006 Guard] Backup confirmation required: set MIGRATION_006_BACKUP_CONFIRMED=true after verifying snapshot.'
    );
  }

  const dbName = String(env.DB_NAME || '').trim();
  if (!dbName) {
    throw new Error('[Migration 006 Guard] DB_NAME is required (never falls back silently).');
  }

  const normalizedDb = dbName.toLowerCase();
  if (FORBIDDEN_DATABASES.has(normalizedDb)) {
    throw new Error(`[Migration 006 Guard] Refusing to run against protected database '${dbName}'.`);
  }

  if (!ALLOWED_REHEARSAL_DATABASES.has(normalizedDb)) {
    throw new Error(
      `[Migration 006 Guard] Rehearsal stage restricts DB_NAME to 'campus_resolve_ledger_crl_restore_test' (received '${dbName}').`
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
    throw new Error(`[Migration 006 Guard] Missing required database configuration: ${missing.join(', ')}.`);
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
 * Parses SQL file into individual non-empty statements (strips full-line `--` comments).
 */
export function splitSqlStatements(sql) {
  const withoutComments = String(sql || '')
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');
  return withoutComments
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Inspects INFORMATION_SCHEMA and roles to determine Migration 006 state.
 */
export async function collectAndInspectMigration006State(conn, dbName) {
  const [userColsRows] = await conn.query(
    `SELECT COLUMN_NAME, COLUMN_TYPE
     FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'users'`,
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
     WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('management_requests', 'complaint_progress_notes')`,
    [dbName]
  );
  const [rolesRows] = await conn.query('SELECT role_name FROM roles');

  const userCols = new Set((userColsRows || []).map((r) => r.COLUMN_NAME));
  const compCols = new Set((compColsRows || []).map((r) => r.COLUMN_NAME));
  const tables = new Set((tablesRows || []).map((r) => r.TABLE_NAME));
  const roleNames = new Set((rolesRows || []).map((r) => r.role_name));

  const statusCol = (compColsRows || []).find((r) => r.COLUMN_NAME === 'status');
  const statusEnum = new Set(
    statusCol?.COLUMN_TYPE ? [...String(statusCol.COLUMN_TYPE).matchAll(/'([^']+)'/g)].map((m) => m[1]) : []
  );
  const verifCol = (verifColsRows || []).find((r) => r.COLUMN_NAME === 'verifier_role');
  const verifEnum = new Set(
    verifCol?.COLUMN_TYPE ? [...String(verifCol.COLUMN_TYPE).matchAll(/'([^']+)'/g)].map((m) => m[1]) : []
  );

  const hasUsersCols =
    userCols.has('approval_status') &&
    userCols.has('approved_by') &&
    userCols.has('approved_at') &&
    userCols.has('approval_remarks');
  const hasCompCols = compCols.has('reporter_user_id') && compCols.has('reporter_role');
  const hasNewTables = tables.has('management_requests') && tables.has('complaint_progress_notes');
  const hasAnyArtifact =
    userCols.has('approval_status') ||
    compCols.has('reporter_user_id') ||
    tables.has('management_requests') ||
    tables.has('complaint_progress_notes') ||
    roleNames.has('Faculty Admin') ||
    roleNames.has('Management');

  const hasExpandedStatuses = [
    'clarification_requested',
    'management_pending',
    'management_approved',
    'management_rejected',
    'management_clarification'
  ].every((s) => statusEnum.has(s));

  const hasSixRoles = ['Student', 'Faculty', 'Faculty Admin', 'HOD', 'Management', 'System Admin'].every((r) =>
    roleNames.has(r)
  );
  const hasReporterVerifRole = verifEnum.has('Reporter') && verifEnum.has('HOD');

  if (hasUsersCols && hasCompCols && hasNewTables && hasExpandedStatuses && hasSixRoles && hasReporterVerifRole) {
    return { status: 'applied', hasUsersCols, hasCompCols, hasNewTables, hasExpandedStatuses, hasSixRoles, hasReporterVerifRole };
  }

  if (!hasAnyArtifact) {
    return { status: 'clean_unapplied', hasUsersCols, hasCompCols, hasNewTables, hasExpandedStatuses, hasSixRoles, hasReporterVerifRole };
  }

  return {
    status: 'partial_or_inconsistent',
    hasUsersCols,
    hasCompCols,
    hasNewTables,
    hasExpandedStatuses,
    hasSixRoles,
    hasReporterVerifRole
  };
}

/**
 * Guarded Migration 006 Runner (supports mocked connections in unit tests).
 */
export async function runMigration006({
  env = process.env,
  connect = null,
  sqlFilePath = path.resolve(process.cwd(), 'migrations/006_six_role_workflow_and_management_routing.sql'),
  logger = console
} = {}) {
  const dbCfg = validateMigration006Config(env);
  if (typeof connect !== 'function') {
    throw new Error('[Migration 006 Guard] Database connector function is required.');
  }

  logger.info(`[Migration 006] Target database: ${dbCfg.database} (host: ${dbCfg.host}, user: ${dbCfg.user})`);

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

    const m005State = await collectAndInspectMigration005State(conn, dbCfg.database);
    if (m005State.status !== 'applied') {
      throw new Error(
        `[Migration 006 Guard] Prerequisite Migration 005 must be 'applied', found '${m005State.status}'.`
      );
    }

    const preState = await collectAndInspectMigration006State(conn, dbCfg.database);
    if (preState.status !== 'clean_unapplied') {
      throw new Error(
        `[Migration 006 Guard] Preflight aborted: expected 'clean_unapplied', found '${preState.status}'.`
      );
    }

    const sql = fs.readFileSync(sqlFilePath, 'utf8');
    const statements = splitSqlStatements(sql);
    for (const stmt of statements) {
      await conn.query(stmt);
    }

    const postState = await collectAndInspectMigration006State(conn, dbCfg.database);
    if (postState.status !== 'applied') {
      throw new Error(
        `[Migration 006 Guard] Postflight verification failed: expected 'applied', found '${postState.status}'.`
      );
    }

    logger.info(`[Migration 006] Completed ${statements.length} statements and verified 'applied' state.`);
    return {
      database: dbCfg.database,
      executedCount: statements.length,
      postState
    };
  } finally {
    if (typeof conn.end === 'function') {
      await conn.end();
    }
  }
}
