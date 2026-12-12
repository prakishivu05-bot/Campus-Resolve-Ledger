import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canViewConfidentialReporter, sanitizeComplaintForRole } from '../src/utils/confidentiality.js';
import { LifecyclePolicyService } from '../src/services/lifecycle-policy.service.js';
import {
  validateMigration007Config,
  collectAndInspectMigration007State,
  runMigration007
} from '../src/utils/migration007-runner.js';
import { ComplaintService } from '../src/services/complaint.service.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Confidentiality: allows reporter, System Admin, and Management; masks Staff, Faculty Admin, HOD (including same-dept), and other Students', () => {
  const confidentialRow = {
    id: 101,
    complaint_code: 'CMP-2026-CONF1',
    student_id: 11,
    reporter_user_id: 11,
    department_id: 54,
    is_confidential: 1,
    student_name: 'Priya Student',
    student_email: 'priya@campus.edu',
    student_identifier: '1CR22CS001',
    title: 'Lab equipment safety concern'
  };

  // Authorized: original reporter, System Admin, Management
  assert.equal(canViewConfidentialReporter(confidentialRow, { id: 11, role: 'Student' }), true);
  assert.equal(canViewConfidentialReporter(confidentialRow, { id: 50, role: 'Management' }), true);
  assert.equal(canViewConfidentialReporter(confidentialRow, { id: 60, role: 'Administrator' }), true);
  assert.equal(canViewConfidentialReporter(confidentialRow, { id: 61, role: 'System Admin' }), true);

  // Unauthorized: Faculty (Staff), Faculty Admin, HOD (even same dept), other Students
  const unauthorizedUsers = [
    { id: 40, role: 'Staff', department_id: 54 },
    { id: 20, role: 'Faculty Admin' },
    { id: 30, role: 'Department Head', department_id: 54 },
    { id: 31, role: 'Department Head', department_id: 38 },
    { id: 12, role: 'Student' }
  ];

  for (const u of unauthorizedUsers) {
    assert.equal(canViewConfidentialReporter(confidentialRow, u), false, `Role ${u.role} must not see confidential identity`);
    const dto = sanitizeComplaintForRole(confidentialRow, u);
    assert.equal(dto.is_confidential, true);
    assert.equal(dto.reporter_identity_masked, true);
    assert.equal(dto.student_id, null);
    assert.equal(dto.reporter_user_id, null);
    assert.equal(dto.student_name, 'Confidential Reporter');
    assert.equal(dto.student_email, 'Confidential Reporter');
    assert.equal(dto.student_identifier, 'Confidential Reporter');
    assert.equal(dto.title, 'Lab equipment safety concern');
  }
});

test('LifecyclePolicyService allows management_approved -> assigned for Department Head and blocks Administrator', () => {
  const complaint = { id: 1, status: 'management_approved', department_id: 54, student_id: 11 };

  const ok = LifecyclePolicyService.validateTransition({
    complaint,
    targetStatus: 'assigned',
    user: { id: 186, role: 'Department Head', department_id: 54 },
    reason: 'Assigning after Management approval'
  });
  assert.equal(ok.newStatus, 'assigned');

  assert.throws(
    () =>
      LifecyclePolicyService.validateTransition({
        complaint,
        targetStatus: 'assigned',
        user: { id: 1, role: 'Administrator' },
        reason: 'Admin should not assign'
      }),
    /not authorized/i
  );
});

test('WorkflowV2Service uses snake_case notification_type in _safeNotify calls and handles Migration 007 guardrails', () => {
  const wv2Src = fs.readFileSync(path.resolve(__dirname, '../src/services/workflow-v2.service.js'), 'utf8');
  assert.doesNotMatch(wv2Src, /_safeNotify\(\{[^}]*notificationType\s*:/);

  assert.throws(() => validateMigration007Config({}), /ALLOW_MIGRATION_007=true/);
  assert.throws(
    () => validateMigration007Config({ ALLOW_MIGRATION_007: 'true', MIGRATION_007_BACKUP_CONFIRMED: 'true', DB_NAME: 'campus_resolve_ledger_crl' }),
    /protected database/i
  );
  assert.throws(
    () => validateMigration007Config({ ALLOW_MIGRATION_007: 'true', MIGRATION_007_BACKUP_CONFIRMED: 'true', DB_NAME: 'campus_resolve_ledger' }),
    /protected database/i
  );
});

test('ComplaintService.createComplaint refuses confidential submission with 503 when Migration 007 is unapplied', async () => {
  const mockPool = {
    async query(sql) {
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[{ COLUMN_NAME: 'reporter_user_id' }]];
      }
      if (sql.includes('FROM categories')) {
        return [[{ id: 1, category_name: 'Infrastructure' }]];
      }
      return [[]];
    }
  };

  await assert.rejects(
    () =>
      ComplaintService.createComplaint(
        11,
        {
          title: 'Confidential Lab Report',
          description: 'Detailed confidential complaint description.',
          category_id: 1,
          location: 'Room 402',
          severity: 'medium',
          is_confidential: true
        },
        null,
        mockPool,
        []
      ),
    (err) => err?.status === 503 && /Migration 007/i.test(err.message)
  );
});

function createMockMigration007Connection({ m6Scenario = 'applied' } = {}) {
  const executedStatements = [];
  let historyExpanded = false;
  let confidentialAdded = false;

  const fullHistoryEnum =
    "enum('submitted','clarification_requested','admin_verified','hod_verified','management_pending','management_approved','management_rejected','management_clarification','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')";
  const preHistoryEnum =
    "enum('submitted','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')";

  const conn = {
    executedStatements,
    async query(sql) {
      const normalized = String(sql).trim();
      if (normalized.startsWith('SELECT VERSION()')) {
        return [[{ version: '8.0.36' }]];
      }
      if (normalized.includes("TABLE_NAME = 'users'")) {
        if (m6Scenario === 'clean_unapplied') {
          return [[{ COLUMN_NAME: 'id', COLUMN_TYPE: 'int' }]];
        }
        return [[
          { COLUMN_NAME: 'approval_status', COLUMN_TYPE: 'enum(\'pending\',\'approved\',\'rejected\')' },
          { COLUMN_NAME: 'approved_by', COLUMN_TYPE: 'int' },
          { COLUMN_NAME: 'approved_at', COLUMN_TYPE: 'timestamp' },
          { COLUMN_NAME: 'approval_remarks', COLUMN_TYPE: 'text' }
        ]];
      }
      if (normalized.includes("TABLE_NAME = 'complaints'") && normalized.includes("COLUMN_NAME = 'is_confidential'")) {
        return [confidentialAdded ? [{ COLUMN_NAME: 'is_confidential', COLUMN_TYPE: 'tinyint(1)', COLUMN_DEFAULT: '0' }] : []];
      }
      if (normalized.includes("TABLE_NAME = 'complaints'")) {
        if (m6Scenario === 'clean_unapplied') {
          return [[{ COLUMN_NAME: 'status', COLUMN_TYPE: preHistoryEnum }]];
        }
        return [[
          { COLUMN_NAME: 'reporter_user_id', COLUMN_TYPE: 'int' },
          { COLUMN_NAME: 'reporter_role', COLUMN_TYPE: 'varchar(50)' },
          {
            COLUMN_NAME: 'status',
            COLUMN_TYPE:
              "enum('submitted','clarification_requested','admin_verified','hod_verified','management_pending','management_approved','management_rejected','management_clarification','under_review','assigned','in_progress','awaiting_verification','reopened','resolved','closed','rejected')"
          }
        ]];
      }
      if (normalized.includes("TABLE_NAME = 'resolution_verifications'")) {
        return [[{ COLUMN_NAME: 'verifier_role', COLUMN_TYPE: "enum('Reporter','HOD','Faculty Admin')" }]];
      }
      if (normalized.includes("TABLE_NAME IN ('management_requests', 'complaint_progress_notes')")) {
        if (m6Scenario === 'clean_unapplied' || m6Scenario === 'partial_or_inconsistent') {
          return [[]];
        }
        return [[{ TABLE_NAME: 'management_requests' }, { TABLE_NAME: 'complaint_progress_notes' }]];
      }
      if (normalized.includes('SELECT role_name FROM roles')) {
        if (m6Scenario === 'clean_unapplied') {
          return [[{ role_name: 'Student' }, { role_name: 'Staff' }]];
        }
        return [[
          { role_name: 'Student' },
          { role_name: 'Faculty' },
          { role_name: 'Faculty Admin' },
          { role_name: 'HOD' },
          { role_name: 'Management' },
          { role_name: 'System Admin' }
        ]];
      }
      if (normalized.includes("TABLE_NAME = 'complaint_status_history'")) {
        const enumType = historyExpanded ? fullHistoryEnum : preHistoryEnum;
        return [[
          { COLUMN_NAME: 'previous_status', COLUMN_TYPE: enumType, IS_NULLABLE: 'YES' },
          { COLUMN_NAME: 'new_status', COLUMN_TYPE: enumType, IS_NULLABLE: 'NO' }
        ]];
      }
      if (normalized.startsWith('ALTER TABLE `complaint_status_history`')) {
        executedStatements.push(normalized);
        historyExpanded = true;
        return [{}];
      }
      if (normalized.startsWith('ALTER TABLE `complaints`')) {
        executedStatements.push(normalized);
        confidentialAdded = true;
        return [{}];
      }
      throw new Error(`Unexpected mock SQL query: ${normalized}`);
    },
    async end() {}
  };

  return conn;
}

const VALID_M007_TEST_ENV = {
  ALLOW_MIGRATION_007: 'true',
  MIGRATION_007_BACKUP_CONFIRMED: 'true',
  DB_NAME: 'campus_resolve_ledger_crl_restore_test',
  DB_HOST: '127.0.0.1',
  DB_MIGRATOR_USER: 'crl_migrator',
  DB_MIGRATOR_PASSWORD: 'mock-password'
};
const M007_SQL_PATH = path.resolve(__dirname, '../migrations/007_status_history_enum_and_confidentiality.sql');
const SILENT_LOGGER = { log() {} };

test('Migration 007 runner recognizes Migration 006 status=applied via collectAndInspectMigration006State and succeeds on mock', async () => {
  const conn = createMockMigration007Connection({ m6Scenario: 'applied' });
  const preState = await collectAndInspectMigration007State(conn, 'campus_resolve_ledger_crl_restore_test');
  assert.equal(preState.migration006State, 'applied');
  assert.equal(preState.state, 'clean_unapplied');

  const result = await runMigration007({
    env: VALID_M007_TEST_ENV,
    connect: async () => conn,
    sqlFilePath: M007_SQL_PATH,
    logger: SILENT_LOGGER
  });

  assert.deepEqual(result, { applied: true, state: 'applied' });
  assert.equal(conn.executedStatements.length, 2);
});

test('Migration 007 guard rejects clean_unapplied Migration 006 state without executing DDL', async () => {
  const conn = createMockMigration007Connection({ m6Scenario: 'clean_unapplied' });

  await assert.rejects(
    () =>
      runMigration007({
        env: VALID_M007_TEST_ENV,
        connect: async () => conn,
        sqlFilePath: M007_SQL_PATH,
        logger: SILENT_LOGGER
      }),
    /Migration 006 must be applied first \(current state: clean_unapplied\)/
  );
  assert.equal(conn.executedStatements.length, 0);
});

test('Migration 007 guard rejects partial_or_inconsistent Migration 006 state without executing DDL', async () => {
  const conn = createMockMigration007Connection({ m6Scenario: 'partial_or_inconsistent' });

  await assert.rejects(
    () =>
      runMigration007({
        env: VALID_M007_TEST_ENV,
        connect: async () => conn,
        sqlFilePath: M007_SQL_PATH,
        logger: SILENT_LOGGER
      }),
    /Migration 006 must be applied first \(current state: partial_or_inconsistent\)/
  );
  assert.equal(conn.executedStatements.length, 0);
});

test('Migration 007 guard safely rejects missing or unexpected Migration 006 state without executing DDL', async () => {
  for (const badResult of [undefined, {}, { status: undefined }, { status: 'unexpected_state' }]) {
    const conn = createMockMigration007Connection({ m6Scenario: 'applied' });
    await assert.rejects(
      () =>
        runMigration007({
          env: VALID_M007_TEST_ENV,
          connect: async () => conn,
          sqlFilePath: M007_SQL_PATH,
          logger: SILENT_LOGGER,
          inspectMigration006: async () => badResult
        }),
      /Migration 006 must be applied first/
    );
    assert.equal(conn.executedStatements.length, 0);
  }
});
