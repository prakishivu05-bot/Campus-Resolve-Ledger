import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  MIGRATION_008_TABLES,
  validateMigration008Config,
  collectAndInspectMigration008State,
  runMigration008
} from '../src/utils/migration008-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const sqlFilePath = path.resolve(__dirname, '../migrations/008_phase2_enhancements.sql');

const baseEnv = {
  ALLOW_MIGRATION_008: 'true',
  MIGRATION_008_BACKUP_CONFIRMED: 'true',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3306',
  DB_USER: 'crl_restore_app',
  DB_PASSWORD: 'mock-password',
  DB_NAME: 'campus_resolve_ledger_crl_restore_test'
};

test('Migration 008 guard rejects protected databases and missing flags', () => {
  for (const protectedDb of ['campus_resolve_ledger', 'campus_resolve_ledger_crl', 'eventsphere_db']) {
    assert.throws(
      () => validateMigration008Config({ ...baseEnv, DB_NAME: protectedDb }),
      /protected database/i
    );
  }
  assert.throws(
    () => validateMigration008Config({ ...baseEnv, ALLOW_MIGRATION_008: 'false' }),
    /Explicit authorization required/i
  );
  assert.throws(
    () => validateMigration008Config({ ...baseEnv, MIGRATION_008_BACKUP_CONFIRMED: 'false' }),
    /Backup confirmation required/i
  );
});

test('Migration 008 runner applies cleanly on clean_unapplied isolated DB and verifies all 8 tables', async () => {
  const created = new Set();
  let ended = false;
  const mockConn = {
    query: async (sql) => {
      if (sql.includes('SELECT DATABASE()')) {
        return [[{ db: 'campus_resolve_ledger_crl_restore_test', version: '8.0.39' }]];
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
        return [[...[...created].map((t) => ({ TABLE_NAME: t }))]];
      }
      const m = sql.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/);
      if (m) created.add(m[1]);
      return [[]];
    },
    end: async () => { ended = true; }
  };

  const result = await runMigration008({
    env: baseEnv,
    connect: async () => mockConn,
    sqlFilePath,
    logger: { log: () => {} },
    inspectMigration005: async () => ({ status: 'applied' }),
    inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
  });

  assert.equal(result.applied, true);
  assert.equal(result.state, 'applied');
  assert.equal(created.size, MIGRATION_008_TABLES.length);
  assert.equal(ended, true);
});

test('Migration 008 runner stops safely if already applied or partially applied or 007 missing', async () => {
  const makeConn = (tablesPresent) => ({
    query: async (sql) => {
      if (sql.includes('SELECT DATABASE()')) {
        return [[{ db: 'campus_resolve_ledger_crl_restore_test', version: '8.0.39' }]];
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
        return [[...tablesPresent.map((t) => ({ TABLE_NAME: t }))]];
      }
      return [[]];
    },
    end: async () => {}
  });

  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => makeConn([]),
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration005: async () => ({ status: 'applied' }),
      inspectMigration007: async () => ({ state: 'clean_unapplied', migration006State: 'applied' })
    }),
    /Migration 007.*must be applied first/i
  );

  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => makeConn(MIGRATION_008_TABLES),
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration005: async () => ({ status: 'applied' }),
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /already applied/i
  );

  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => makeConn(['external_departments']),
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration005: async () => ({ status: 'applied' }),
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /partial schema state/i
  );
});

function createMigration005SchemaMock({
  includeHistoryTable = true,
  triggers = [
    {
      trigger_name: 'trg_cvh_no_update',
      event_object_table: 'complaint_verification_history',
      action_timing: 'BEFORE',
      event_manipulation: 'UPDATE',
      action_statement: "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; updates are prohibited.'"
    },
    {
      trigger_name: 'trg_cvh_no_delete',
      event_object_table: 'complaint_verification_history',
      action_timing: 'BEFORE',
      event_manipulation: 'DELETE',
      action_statement: "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; deletes are prohibited.'"
    }
  ],
  verifCols = ['verifier_role', 'is_legacy', 'active_resolution_id', 'active_verifier_role']
} = {}) {
  const ddlExecuted = [];
  const m8Created = new Set();

  const conn = {
    query: async (sql) => {
      if (sql.includes('SELECT DATABASE()')) {
        return [[{ db: 'campus_resolve_ledger_crl_restore_test', version: '8.0.39' }]];
      }
      if (sql.includes("TABLE_NAME = 'resolutions'")) {
        return [[{ COLUMN_NAME: 'submitted_at' }, { COLUMN_NAME: 'cycle_number' }]];
      }
      if (sql.includes("TABLE_NAME = 'complaints'")) {
        return [[
          {
            COLUMN_NAME: 'status',
            COLUMN_TYPE: "enum('submitted','admin_verified','hod_verified','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')"
          },
          { COLUMN_NAME: 'admin_verified_by' },
          { COLUMN_NAME: 'admin_verified_at' },
          { COLUMN_NAME: 'hod_verified_by' },
          { COLUMN_NAME: 'hod_verified_at' }
        ]];
      }
      if (sql.includes("TABLE_NAME = 'resolution_verifications'")) {
        return [verifCols.map((c) => ({ COLUMN_NAME: c }))];
      }
      if (sql.includes("TABLE_NAME = 'complaint_verification_history'")) {
        return [includeHistoryTable ? [{ TABLE_NAME: 'complaint_verification_history' }] : []];
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLE_CONSTRAINTS')) {
        return [[
          { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_admin_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
          { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_hod_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
          { TABLE_NAME: 'resolution_verifications', CONSTRAINT_NAME: 'chk_res_verif_active_role_not_null', CONSTRAINT_TYPE: 'CHECK' },
          { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_actor', CONSTRAINT_TYPE: 'CHECK' },
          { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_decision', CONSTRAINT_TYPE: 'CHECK' }
        ]];
      }
      if (sql.includes('INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS')) {
        return [[
          { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'fk_cvh_complaint', DELETE_RULE: 'RESTRICT', UPDATE_RULE: 'RESTRICT' }
        ]];
      }
      if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [[
          { TABLE_NAME: 'resolutions', INDEX_NAME: 'uq_resolutions_complaint_cycle' },
          { TABLE_NAME: 'resolution_verifications', INDEX_NAME: 'uq_res_verif_active_role' }
        ]];
      }
      if (sql.includes('INFORMATION_SCHEMA.TRIGGERS')) {
        return [triggers];
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
        return [[...[...m8Created].map((t) => ({ TABLE_NAME: t }))]];
      }
      const m = sql.match(/CREATE TABLE IF NOT EXISTS `([^`]+)`/);
      if (m) {
        ddlExecuted.push(m[1]);
        m8Created.add(m[1]);
      }
      return [[]];
    },
    end: async () => {}
  };

  return { conn, ddlExecuted };
}

test('Migration 008 preflight integrates real Migration 005 inspector: succeeds when 005 is applied and blocks missing/invalid 005 state with zero DDL', async () => {
  // 1. Migration 005 fully applied -> Migration 008 succeeds
  const full = createMigration005SchemaMock();
  const ok = await runMigration008({
    env: baseEnv,
    connect: async () => full.conn,
    sqlFilePath,
    logger: { log: () => {} },
    inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
  });
  assert.equal(ok.applied, true);
  assert.equal(full.ddlExecuted.length, MIGRATION_008_TABLES.length);

  // 2. Missing trigger -> stops with zero DDL
  const missingTrg = createMigration005SchemaMock({
    triggers: [{
      trigger_name: 'trg_cvh_no_update',
      event_object_table: 'complaint_verification_history',
      action_timing: 'BEFORE',
      event_manipulation: 'UPDATE',
      action_statement: "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; updates are prohibited.'"
    }]
  });
  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => missingTrg.conn,
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /Migration 005 must be fully applied first.*partially_applied/i
  );
  assert.equal(missingTrg.ddlExecuted.length, 0);

  // 3. Missing history table -> stops with zero DDL
  const missingTable = createMigration005SchemaMock({ includeHistoryTable: false });
  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => missingTable.conn,
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /Migration 005 must be fully applied first.*partially_applied/i
  );
  assert.equal(missingTable.ddlExecuted.length, 0);

  // 4. Incorrect trigger timing/definition -> stops with zero DDL
  const badTrigger = createMigration005SchemaMock({
    triggers: [
      {
        trigger_name: 'trg_cvh_no_update',
        event_object_table: 'complaint_verification_history',
        action_timing: 'AFTER',
        event_manipulation: 'UPDATE',
        action_statement: "SIGNAL SQLSTATE '45000'"
      },
      {
        trigger_name: 'trg_cvh_no_delete',
        event_object_table: 'complaint_verification_history',
        action_timing: 'BEFORE',
        event_manipulation: 'DELETE',
        action_statement: "SIGNAL SQLSTATE '45000'"
      }
    ]
  });
  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => badTrigger.conn,
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /Migration 005 must be fully applied first.*conflicting_preexisting_objects/i
  );
  assert.equal(badTrigger.ddlExecuted.length, 0);

  // 5. Partially applied Migration 005 (missing resolution_verifications columns) -> stops with zero DDL
  const partialCols = createMigration005SchemaMock({ verifCols: ['verifier_role'] });
  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => partialCols.conn,
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /Migration 005 must be fully applied first.*partially_applied/i
  );
  assert.equal(partialCols.ddlExecuted.length, 0);
});

test('Migration 005 trigger visibility restriction: unprivileged account lacking TRIGGER privilege stays safely blocked with diagnostic reason and zero DDL', async () => {
  const unpriv = createMigration005SchemaMock({ triggers: [] });
  const origQuery = unpriv.conn.query;
  unpriv.conn.query = async (sql, params) => {
    if (sql.includes('SHOW GRANTS FOR CURRENT_USER()')) {
      return [[
        { 'Grants for crl_restore_app@127.0.0.1': 'GRANT USAGE ON *.* TO `crl_restore_app`@`127.0.0.1`' },
        { 'Grants for crl_restore_app@127.0.0.1': 'GRANT SELECT, INSERT, UPDATE, DELETE ON `campus_resolve_ledger_crl_restore_test`.* TO `crl_restore_app`@`127.0.0.1`' }
      ]];
    }
    return origQuery(sql, params);
  };

  const state = await collectAndInspectMigration008State(
    unpriv.conn,
    'campus_resolve_ledger_crl_restore_test',
    { inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' }) }
  );
  assert.equal(state.migration005State, 'partially_applied');
  assert.equal(state.migration005Details.triggerVisibilityRestricted, true);
  assert.match(state.migration005Details.triggerVisibilityReason, /lacks TRIGGER privilege/i);

  await assert.rejects(
    () => runMigration008({
      env: baseEnv,
      connect: async () => unpriv.conn,
      sqlFilePath,
      logger: { log: () => {} },
      inspectMigration007: async () => ({ state: 'applied', migration006State: 'applied' })
    }),
    /lacks TRIGGER privilege.*INFORMATION_SCHEMA\.TRIGGERS/i
  );
  assert.equal(unpriv.ddlExecuted.length, 0);
});
