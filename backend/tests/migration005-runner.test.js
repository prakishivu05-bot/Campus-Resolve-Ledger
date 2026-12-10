import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LifecyclePolicyService } from '../src/services/lifecycle-policy.service.js';
import { validateMigration005Config, runMigration005 } from '../src/utils/migration005-runner.js';

const SQL_PATH = path.resolve(process.cwd(), 'migrations/005_lifecycle_triage_and_dual_confirmation.sql');

describe('Task 43.8 — Migration 005 Artifact & Guarded Runner (Mocked Only, Zero MySQL)', () => {
  const validEnv = {
    ALLOW_MIGRATION_005: 'true',
    MIGRATION_005_BACKUP_CONFIRMED: 'true',
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_MIGRATOR_USER: 'crl_migrator',
    DB_MIGRATOR_PASSWORD: 'test-only-migrator-password',
    DB_NAME: 'campus_resolve_ledger_crl_restore_test'
  };

  test('005 SQL file exists, parses into 10 ordered statements, and meets all structural rules', () => {
    assert.equal(fs.existsSync(SQL_PATH), true);
    const sql = fs.readFileSync(SQL_PATH, 'utf8');
    assert.equal(/\bCREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\b/i.test(sql), false);

    const stmts = LifecyclePolicyService.parseMigrationStatements(sql);
    assert.equal(stmts.length, 10);

    // 1. All 9 baseline statuses + new triage statuses preserved
    for (const st of ['submitted', 'admin_verified', 'hod_verified', 'under_review', 'assigned', 'in_progress', 'awaiting_verification', 'reopened', 'resolved', 'closed', 'rejected']) {
      assert.ok(stmts[0].includes(`'${st}'`), `Missing status ${st}`);
    }
    // 2. History table + CHECK constraints + RESTRICT FKs
    assert.ok(stmts[1].includes('CREATE TABLE `complaint_verification_history`'));
    assert.ok(stmts[1].includes('chk_cvh_stage_actor'));
    assert.ok(stmts[1].includes('chk_cvh_stage_decision'));
    assert.ok(stmts[1].includes('ON DELETE RESTRICT ON UPDATE RESTRICT'));
    // 3 & 4. Both single-statement append-only triggers
    assert.ok(stmts[2].includes('CREATE TRIGGER `trg_cvh_no_update`'));
    assert.ok(stmts[3].includes('CREATE TRIGGER `trg_cvh_no_delete`'));
    // 5, 6, 7. Resolution cycle column -> CTE reconciliation -> unique index
    assert.ok(stmts[4].includes('ADD COLUMN `cycle_number`'));
    assert.ok(stmts[5].includes('WITH `ranked_resolutions`'));
    assert.ok(stmts[6].includes('uq_resolutions_complaint_cycle'));
    // 8, 9, 10. Legacy marking BEFORE CHECK, VIRTUAL generated columns & unique index
    assert.ok(stmts[7].includes('ADD COLUMN `verifier_role`'));
    assert.ok(stmts[8].includes('SET `is_legacy` = TRUE'));
    assert.ok(stmts[9].includes('chk_res_verif_active_role_not_null'));
    assert.ok(stmts[9].includes('active_resolution_id'));
    assert.ok(stmts[9].includes('active_verifier_role'));
    assert.ok(stmts[9].includes('VIRTUAL AFTER `is_legacy`'));
    assert.ok(stmts[9].includes('VIRTUAL AFTER `active_resolution_id`'));
    assert.equal(/\bSTORED\b/i.test(stmts[9]), false);
    assert.ok(stmts[9].includes('uq_res_verif_active_role'));
  });

  test('safety gates reject missing env, missing auth, missing backup confirmation, and forbidden/unlisted databases', () => {
    assert.throws(() => validateMigration005Config({ ...validEnv, ALLOW_MIGRATION_005: 'false' }), /ALLOW_MIGRATION_005/);
    assert.throws(() => validateMigration005Config({ ...validEnv, MIGRATION_005_BACKUP_CONFIRMED: 'false' }), /BACKUP_CONFIRMED/);
    assert.throws(() => validateMigration005Config({ ...validEnv, DB_NAME: '' }), /DB_NAME/);
    assert.throws(() => validateMigration005Config({ ...validEnv, DB_NAME: 'campus_resolve_ledger' }), /protected database 'campus_resolve_ledger'/i);
    assert.throws(() => validateMigration005Config({ ...validEnv, DB_NAME: 'campus_resolve_ledger_crl' }), /protected database 'campus_resolve_ledger_crl'/i);
    assert.throws(() => validateMigration005Config({ ...validEnv, DB_NAME: 'unrelated_test_db' }), /campus_resolve_ledger_crl_restore_test/);
    assert.throws(() => validateMigration005Config({ ...validEnv, DB_MIGRATOR_PASSWORD: '' }), /Missing required/);
  });

  function makeMockConn({ version = '8.0.46', stateMode = 'clean_then_applied', failOnStatement = null, postflightPartial = false } = {}) {
    let migrated = stateMode === 'applied';
    let ddlCount = 0;
    return {
      query: async (sql) => {
        if (sql.includes('SELECT VERSION()')) return [[{ version }]];
        if (sql.includes('GROUP BY complaint_id, submitted_at')) return [[]];
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS') && sql.includes("'resolutions'")) {
          return [migrated ? [{ COLUMN_NAME: 'submitted_at' }, { COLUMN_NAME: 'cycle_number' }] : [{ COLUMN_NAME: 'submitted_at' }]];
        }
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS') && sql.includes("'complaints'")) {
          if (!migrated) return [[{ COLUMN_NAME: 'status', COLUMN_TYPE: "enum('submitted','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')" }]];
          return [[
            { COLUMN_NAME: 'status', COLUMN_TYPE: "enum('submitted','admin_verified','hod_verified','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')" },
            { COLUMN_NAME: 'admin_verified_by' }, { COLUMN_NAME: 'admin_verified_at' },
            { COLUMN_NAME: 'hod_verified_by' }, { COLUMN_NAME: 'hod_verified_at' }
          ]];
        }
        if (sql.includes('INFORMATION_SCHEMA.COLUMNS') && sql.includes("'resolution_verifications'")) {
          return [migrated ? [{ COLUMN_NAME: 'verifier_role' }, { COLUMN_NAME: 'is_legacy' }, { COLUMN_NAME: 'active_resolution_id' }, { COLUMN_NAME: 'active_verifier_role' }] : [[]][0]];
        }
        if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
          return [migrated ? [{ TABLE_NAME: 'complaint_verification_history' }] : []];
        }
        if (sql.includes('INFORMATION_SCHEMA.TABLE_CONSTRAINTS')) {
          if (stateMode === 'partial') return [[{ TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_admin_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' }]];
          if (!migrated) return [[]];
          return [[
            { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_admin_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
            { TABLE_NAME: 'complaints', CONSTRAINT_NAME: 'fk_complaints_hod_verified_by', CONSTRAINT_TYPE: 'FOREIGN KEY' },
            { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_actor', CONSTRAINT_TYPE: 'CHECK' },
            { TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'chk_cvh_stage_decision', CONSTRAINT_TYPE: 'CHECK' },
            { TABLE_NAME: 'resolution_verifications', CONSTRAINT_NAME: 'chk_res_verif_active_role_not_null', CONSTRAINT_TYPE: 'CHECK' }
          ]];
        }
        if (sql.includes('INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS')) {
          return [migrated ? [{ TABLE_NAME: 'complaint_verification_history', CONSTRAINT_NAME: 'fk_cvh_department', DELETE_RULE: 'RESTRICT', UPDATE_RULE: 'RESTRICT' }] : []];
        }
        if (sql.includes('INFORMATION_SCHEMA.STATISTICS')) {
          return [migrated ? [{ TABLE_NAME: 'resolutions', INDEX_NAME: 'uq_resolutions_complaint_cycle' }, { TABLE_NAME: 'resolution_verifications', INDEX_NAME: 'uq_res_verif_active_role' }] : []];
        }
        if (sql.includes('INFORMATION_SCHEMA.TRIGGERS')) {
          if (stateMode === 'conflict') {
            return [[{ trigger_name: 'trg_cvh_no_update', event_object_table: 'other', action_timing: 'AFTER', event_manipulation: 'UPDATE', action_statement: 'SET @a=1' }]];
          }
          if (!migrated || postflightPartial) return [[]];
          return [[
            { trigger_name: 'trg_cvh_no_update', event_object_table: 'complaint_verification_history', action_timing: 'BEFORE', event_manipulation: 'UPDATE', action_statement: "SIGNAL SQLSTATE '45000'" },
            { trigger_name: 'trg_cvh_no_delete', event_object_table: 'complaint_verification_history', action_timing: 'BEFORE', event_manipulation: 'DELETE', action_statement: "SIGNAL SQLSTATE '45000'" }
          ]];
        }

        // Migration DDL/DML statement execution
        ddlCount += 1;
        if (failOnStatement && ddlCount === failOnStatement) {
          throw new Error(`Simulated failure at #${ddlCount}`);
        }
        if (ddlCount === 10) migrated = true;
        return [[]];
      },
      end: async () => {}
    };
  }

  test('runner succeeds on clean_unapplied + MySQL >= 8.0.16 and never logs secrets', async () => {
    const logs = [];
    const res = await runMigration005({
      env: validEnv,
      connect: async () => makeMockConn(),
      sqlFilePath: SQL_PATH,
      logger: { info: (m) => logs.push(m) }
    });
    assert.equal(res.executedCount, 10);
    assert.equal(res.postState.status, 'applied');
    assert.equal(logs.join('\n').includes('test-only-migrator-password'), false);
    assert.ok(logs[0].includes('campus_resolve_ledger_crl'));
  });

  test('runner rejects unsupported MySQL version, applied, partial, conflict, sequential failure & postflight failure', async () => {
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ version: '8.0.15' }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      /8\.0\.16/
    );
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ stateMode: 'applied' }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      /found 'applied'/
    );
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ stateMode: 'partial' }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      /partially_applied/
    );
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ stateMode: 'conflict' }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      /conflicting_preexisting_objects/
    );
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ failOnStatement: 3 }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      (err) => err.statementIndex === 3 && err.cause?.message.includes('Simulated failure at #3')
    );
    await assert.rejects(
      () => runMigration005({ env: validEnv, connect: async () => makeMockConn({ postflightPartial: true }), sqlFilePath: SQL_PATH, logger: { info: () => {} } }),
      /Postflight verification failed/
    );
  });

  test('Task 78 — rejected targets and .env default DB execute zero SQL and never invoke connect', async () => {
    const dotenvParsed = {
      DB_HOST: '127.0.0.1',
      DB_PORT: '3306',
      DB_USER: 'crl_app',
      DB_PASSWORD: 'test-only-app-password',
      DB_NAME: 'campus_resolve_ledger_crl',
      ALLOW_MIGRATION_005: 'true',
      MIGRATION_005_BACKUP_CONFIRMED: 'true'
    };

    for (const badDb of ['campus_resolve_ledger', 'campus_resolve_ledger_crl', 'some_other_db', '']) {
      let connectCalled = false;
      let queryCalled = false;
      await assert.rejects(
        () =>
          runMigration005({
            env: { ...dotenvParsed, DB_NAME: badDb },
            connect: async () => {
              connectCalled = true;
              return {
                query: async () => {
                  queryCalled = true;
                  return [[]];
                }
              };
            },
            sqlFilePath: SQL_PATH,
            logger: { info: () => {} }
          }),
        (err) => !String(err.message).includes('test-only-app-password')
      );
      assert.equal(connectCalled, false, `connect must not be called for '${badDb}'`);
      assert.equal(queryCalled, false, `zero SQL must execute for '${badDb}'`);
    }

    // Explicit override to approved restore-test DB succeeds
    const cfg = validateMigration005Config({
      ...dotenvParsed,
      DB_NAME: 'campus_resolve_ledger_crl_restore_test',
      DB_MIGRATOR_USER: 'crl_migrator',
      DB_MIGRATOR_PASSWORD: 'test-only-migrator-password'
    });
    assert.equal(cfg.database, 'campus_resolve_ledger_crl_restore_test');
  });
});
