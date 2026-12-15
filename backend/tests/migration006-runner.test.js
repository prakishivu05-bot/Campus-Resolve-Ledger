import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  validateMigration006Config,
  splitSqlStatements,
  runMigration006
} from '../src/utils/migration006-runner.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SQL_006_PATH = path.resolve(__dirname, '../migrations/006_six_role_workflow_and_management_routing.sql');

const VALID_ENV = {
  ALLOW_MIGRATION_006: 'true',
  MIGRATION_006_BACKUP_CONFIRMED: 'true',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3306',
  DB_NAME: 'campus_resolve_ledger_crl_restore_test',
  DB_MIGRATOR_USER: 'crl_migrator',
  DB_MIGRATOR_PASSWORD: 'test-only-placeholder-password'
};

function makeMockConnection({ m005Applied = true, m006State = 'clean_unapplied' } = {}) {
  let currentM006State = m006State;
  const executed = [];

  return {
    executed,
    async query(sql) {
      const text = String(sql);
      if (text.includes('SELECT VERSION()')) {
        return [[{ version: '8.0.46' }]];
      }
      if (text.includes("TABLE_NAME = 'resolutions'")) {
        return [
          m005Applied
            ? [{ COLUMN_NAME: 'id' }, { COLUMN_NAME: 'complaint_id' }, { COLUMN_NAME: 'submitted_at' }, { COLUMN_NAME: 'cycle_number' }]
            : [{ COLUMN_NAME: 'id' }, { COLUMN_NAME: 'complaint_id' }, { COLUMN_NAME: 'submitted_at' }]
        ];
      }
      if (text.includes("TABLE_NAME = 'complaints'")) {
        const base = [
          {
            COLUMN_NAME: 'status',
            COLUMN_TYPE:
              currentM006State === 'applied'
                ? "enum('submitted','clarification_requested','admin_verified','hod_verified','management_pending','management_approved','management_rejected','management_clarification','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')"
                : "enum('submitted','admin_verified','hod_verified','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')"
          },
          ...(m005Applied
            ? [
                { COLUMN_NAME: 'admin_verified_by' },
                { COLUMN_NAME: 'admin_verified_at' },
                { COLUMN_NAME: 'admin_verification_remarks' },
                { COLUMN_NAME: 'hod_verified_by' },
                { COLUMN_NAME: 'hod_verified_at' },
                { COLUMN_NAME: 'hod_verification_remarks' }
              ]
            : [])
        ];
        if (currentM006State === 'applied') {
          base.push({ COLUMN_NAME: 'reporter_user_id' }, { COLUMN_NAME: 'reporter_role' });
        } else if (currentM006State === 'partial') {
          base.push({ COLUMN_NAME: 'reporter_user_id' });
        }
        return [base];
      }
      if (text.includes("TABLE_NAME = 'resolution_verifications'")) {
        return [
          m005Applied
            ? [
                {
                  COLUMN_NAME: 'verifier_role',
                  COLUMN_TYPE:
                    currentM006State === 'applied'
                      ? "enum('Department Head','HOD','Student','Reporter')"
                      : "enum('Department Head','Student')"
                },
                { COLUMN_NAME: 'is_legacy' },
                { COLUMN_NAME: 'active_resolution_id' },
                { COLUMN_NAME: 'active_verifier_role' }
              ]
            : []
        ];
      }
      if (text.includes("TABLE_NAME = 'complaint_verification_history'")) {
        return [m005Applied ? [{ TABLE_NAME: 'complaint_verification_history' }] : []];
      }
      if (text.includes("TABLE_NAME IN ('complaints', 'complaint_verification_history', 'resolution_verifications')")) {
        return [
          m005Applied
            ? [
                { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_admin_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
                { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_hod_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
                { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_actor', CONSTRAINT_TYPE: 'CHECK' },
                { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_decision', CONSTRAINT_TYPE: 'CHECK' },
                { TABLE_NAME: 'resolution_verifications', CONSTRAINT_NAME: 'chk_res_verif_active_role_not_null', CONSTRAINT_TYPE: 'CHECK' }
              ]
            : []
        ];
      }
      if (text.includes('REFERENTIAL_CONSTRAINTS')) {
        return [
          m005Applied
            ? [
                { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'fk_cvh_complaint', DELETE_RULE: 'RESTRICT', UPDATE_RULE: 'RESTRICT' },
                { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'fk_cvh_actor', DELETE_RULE: 'RESTRICT', UPDATE_RULE: 'RESTRICT' },
                { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'fk_cvh_department', DELETE_RULE: 'RESTRICT', UPDATE_RULE: 'RESTRICT' }
              ]
            : []
        ];
      }
      if (text.includes('INFORMATION_SCHEMA.STATISTICS')) {
        return [
          m005Applied
            ? [
                { TABLE_NAME: 'resolutions', INDEX_NAME: 'uq_resolutions_complaint_cycle' },
                { TABLE_NAME: 'resolution_verifications', INDEX_NAME: 'uq_res_verif_active_role' }
              ]
            : []
        ];
      }
      if (text.includes('INFORMATION_SCHEMA.TRIGGERS')) {
        return [
          m005Applied
            ? [
                { trigger_name: 'trg_cvh_no_update', event_object_table: 'complaint_verification_history', action_timing: 'BEFORE', event_manipulation: 'UPDATE', action_statement: "SIGNAL SQLSTATE '45000'" },
                { trigger_name: 'trg_cvh_no_delete', event_object_table: 'complaint_verification_history', action_timing: 'BEFORE', event_manipulation: 'DELETE', action_statement: "SIGNAL SQLSTATE '45000'" }
              ]
            : []
        ];
      }
      if (text.includes("TABLE_NAME = 'users'")) {
        return [
          currentM006State === 'applied'
            ? [
                { COLUMN_NAME: 'approval_status' },
                { COLUMN_NAME: 'approved_by' },
                { COLUMN_NAME: 'approved_at' },
                { COLUMN_NAME: 'approval_remarks' }
              ]
            : [{ COLUMN_NAME: 'id' }, { COLUMN_NAME: 'is_active' }]
        ];
      }
      if (text.includes("TABLE_NAME IN ('management_requests', 'complaint_progress_notes')")) {
        return [
          currentM006State === 'applied'
            ? [{ TABLE_NAME: 'management_requests' }, { TABLE_NAME: 'complaint_progress_notes' }]
            : []
        ];
      }
      if (text.includes('SELECT role_name FROM roles')) {
        return [
          currentM006State === 'applied'
            ? [
                { role_name: 'Student' },
                { role_name: 'Faculty' },
                { role_name: 'Faculty Admin' },
                { role_name: 'HOD' },
                { role_name: 'Management' },
                { role_name: 'System Admin' }
              ]
            : [{ role_name: 'Student' }, { role_name: 'Staff' }, { role_name: 'Department Head' }, { role_name: 'Administrator' }]
        ];
      }

      executed.push(text);
      if (text.includes('ALTER TABLE `resolution_verifications`')) {
        currentM006State = 'applied';
      }
      return [[]];
    },
    async end() {}
  };
}

test('Task 75 — validateMigration006Config enforces flags, target DB isolation, and credentials', () => {
  assert.throws(() => validateMigration006Config({ ...VALID_ENV, ALLOW_MIGRATION_006: 'false' }), /ALLOW_MIGRATION_006/);
  assert.throws(
    () => validateMigration006Config({ ...VALID_ENV, MIGRATION_006_BACKUP_CONFIRMED: 'false' }),
    /MIGRATION_006_BACKUP_CONFIRMED/
  );
  assert.throws(() => validateMigration006Config({ ...VALID_ENV, DB_NAME: '' }), /DB_NAME is required/);
  assert.throws(
    () => validateMigration006Config({ ...VALID_ENV, DB_NAME: 'campus_resolve_ledger' }),
    /protected database/
  );
  assert.throws(
    () => validateMigration006Config({ ...VALID_ENV, DB_NAME: 'campus_resolve_ledger_crl' }),
    /protected database/
  );
  assert.throws(
    () => validateMigration006Config({ ...VALID_ENV, DB_NAME: 'some_other_db' }),
    /campus_resolve_ledger_crl_restore_test/
  );

  const cfg = validateMigration006Config(VALID_ENV);
  assert.equal(cfg.database, 'campus_resolve_ledger_crl_restore_test');
  assert.equal(cfg.user, 'crl_migrator');
});

test('Task 75 — runMigration006 aborts when Migration 005 is not applied or 006 is partial/applied', async () => {
  await assert.rejects(
    () =>
      runMigration006({
        env: VALID_ENV,
        sqlFilePath: SQL_006_PATH,
        connect: async () => makeMockConnection({ m005Applied: false }),
        logger: { info: () => {} }
      }),
    /Prerequisite Migration 005 must be 'applied'/
  );

  await assert.rejects(
    () =>
      runMigration006({
        env: VALID_ENV,
        sqlFilePath: SQL_006_PATH,
        connect: async () => makeMockConnection({ m005Applied: true, m006State: 'partial' }),
        logger: { info: () => {} }
      }),
    /expected 'clean_unapplied', found 'partial_or_inconsistent'/
  );

  await assert.rejects(
    () =>
      runMigration006({
        env: VALID_ENV,
        sqlFilePath: SQL_006_PATH,
        connect: async () => makeMockConnection({ m005Applied: true, m006State: 'applied' }),
        logger: { info: () => {} }
      }),
    /expected 'clean_unapplied', found 'applied'/
  );
});

test('Task 75 — runMigration006 executes statements cleanly in mocked rehearsal & logs zero secrets', async () => {
  const logs = [];
  const mockConn = makeMockConnection({ m005Applied: true, m006State: 'clean_unapplied' });

  const result = await runMigration006({
    env: VALID_ENV,
    sqlFilePath: SQL_006_PATH,
    connect: async () => mockConn,
    logger: { info: (msg) => logs.push(msg) }
  });

  assert.equal(result.database, 'campus_resolve_ledger_crl_restore_test');
  assert.equal(result.postState.status, 'applied');
  assert.equal(result.executedCount, 11);
  assert.equal(mockConn.executed.length, result.executedCount);
  assert.equal(logs.some((l) => l.includes(VALID_ENV.DB_MIGRATOR_PASSWORD)), false);
  assert.ok(splitSqlStatements('-- comment\nSELECT 1;\nSELECT 2;').length === 2);
});

test('Task 75.1 — Provisioning SQL matches 127.0.0.1 TCP host and never grants wildcard or cross-DB access', (t) => {
  const sqlPath = path.resolve(__dirname, '../scripts/provision_crl_restore_test_accounts.sql');
  if (!fs.existsSync(sqlPath)) {
    t.skip('Local-only restore-test provisioning SQL is excluded from Git');
    return;
  }
  const sql = fs.readFileSync(sqlPath, 'utf8');
  assert.ok(sql.includes("'crl_restore_tester'@'127.0.0.1'"));
  assert.ok(sql.includes("'crl_migrator'@'127.0.0.1'"));
  assert.ok(sql.includes("'crl_restore_app'@'127.0.0.1'"));
  assert.equal(sql.includes('@\'%\''), false);
  assert.equal(sql.includes('@\'localhost\''), false);
  assert.equal(sql.includes('ON *.*'), false);
  assert.equal(sql.includes('ON `campus_resolve_ledger`'), false);
  assert.equal(sql.includes('ON `campus_resolve_ledger_crl`'), false);
});

test('Task 87 — Migration 006 active_verifier_role uses VIRTUAL (never STORED) matching Migration 005', () => {
  const sql006 = fs.readFileSync(SQL_006_PATH, 'utf8');
  const stmts = splitSqlStatements(sql006);
  const resVerifStmt = stmts.find((s) => s.includes('ALTER TABLE `resolution_verifications`'));
  assert.ok(resVerifStmt, 'Expected ALTER TABLE resolution_verifications statement in Migration 006');
  assert.ok(resVerifStmt.includes('VIRTUAL'), 'active_verifier_role must be VIRTUAL');
  assert.equal(/\bSTORED\b/i.test(sql006), false, 'Migration 006 must not contain STORED generated columns');
});
