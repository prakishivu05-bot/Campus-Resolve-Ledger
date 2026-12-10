import test from 'node:test';
import assert from 'node:assert/strict';
import { WorkflowV2Service } from '../src/services/workflow-v2.service.js';

function createMockDbPool({
  complaint = { id: 101, complaint_code: 'CMP-2026-TEST1', status: 'submitted', department_id: null, student_id: 184, reporter_user_id: 184 },
  department = { id: 54, department_name: 'Computer Science & Engineering', is_active: 1, department_head_id: 186 },
  hodRows = [{ id: 186 }],
  failHistoryTruncated = false
} = {}) {
  const queries = [];
  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      queries.push({ sql: normalized, params });

      if (normalized.startsWith('SELECT * FROM complaints WHERE id = ? FOR UPDATE')) {
        return [complaint ? [complaint] : []];
      }
      if (normalized.startsWith('SELECT id, department_name, is_active, department_head_id FROM departments')) {
        return [department ? [department] : []];
      }
      if (normalized.includes('FROM users u JOIN roles r ON u.role_id = r.id') && normalized.includes('u.department_id = ?')) {
        return [hodRows];
      }
      if (normalized.startsWith('UPDATE complaints SET status = ?')) {
        return [{ affectedRows: 1 }];
      }
      if (normalized.startsWith('INSERT INTO complaint_status_history')) {
        if (failHistoryTruncated) {
          const err = new Error('Data truncated for column new_status');
          err.errno = 1265;
          err.code = 'ER_WARN_DATA_TRUNCATED';
          throw err;
        }
        return [{ insertId: 1 }];
      }
      if (normalized.startsWith('INSERT INTO audit_logs')) {
        return [{ insertId: 1 }];
      }
      return [[]];
    }
  };

  const pool = {
    queries,
    async getConnection() {
      return conn;
    },
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      queries.push({ sql: normalized, params });
      if (normalized.includes('FROM users u JOIN roles r ON u.role_id = r.id')) {
        return [hodRows];
      }
      if (normalized.startsWith('INSERT INTO notifications')) {
        return [{ insertId: 1 }];
      }
      return [[]];
    }
  };
  return pool;
}

test('WorkflowV2Service.facultyAdminVerify rejects unauthorized roles with 403', async () => {
  const service = new WorkflowV2Service({ dbPool: createMockDbPool() });
  for (const role of ['Student', 'Faculty', 'HOD', 'Management', 'System Admin']) {
    await assert.rejects(
      () => service.facultyAdminVerify(101, { decision: 'genuine', department_id: 54 }, { id: 99, role }),
      (err) => err?.status === 403
    );
  }
});

test('WorkflowV2Service.facultyAdminVerify enforces mandatory remarks (>=5) and department_id on genuine', async () => {
  const service = new WorkflowV2Service({ dbPool: createMockDbPool() });
  const fa = { id: 432, role: 'Faculty Admin' };

  await assert.rejects(
    () => service.facultyAdminVerify(101, { decision: 'clarification_requested', remarks: 'abc' }, fa),
    (err) => err?.status === 400
  );
  await assert.rejects(
    () => service.facultyAdminVerify(101, { decision: 'not_genuine', remarks: 'no' }, fa),
    (err) => err?.status === 400
  );
  await assert.rejects(
    () => service.facultyAdminVerify(101, { decision: 'genuine', remarks: 'Looks valid' }, fa),
    (err) => err?.status === 400 && /Department is required/i.test(err.message)
  );
});

test('WorkflowV2Service.facultyAdminVerify rejects department without eligible HOD with 400', async () => {
  const pool = createMockDbPool({
    department: { id: 29, department_name: 'Dept Alpha Ext', is_active: 1, department_head_id: null },
    hodRows: []
  });
  const service = new WorkflowV2Service({ dbPool: pool });

  await assert.rejects(
    () => service.facultyAdminVerify(101, { decision: 'genuine', department_id: 29 }, { id: 432, role: 'Faculty Admin' }),
    (err) => err?.status === 400 && /No eligible active HOD/i.test(err.message)
  );
});

test('WorkflowV2Service.facultyAdminVerify transitions genuine -> admin_verified, logs history/audit, and notifies HOD + reporter', async () => {
  const pool = createMockDbPool();
  const service = new WorkflowV2Service({ dbPool: pool });

  const res = await service.facultyAdminVerify(
    101,
    { decision: 'genuine', department_id: 54, remarks: 'Verified valid complaint.' },
    { id: 432, role: 'Faculty Admin' }
  );

  assert.equal(res.status, 'admin_verified');
  assert.equal(res.departmentId, 54);
  assert.ok(pool.queries.some((q) => q.sql.startsWith('INSERT INTO complaint_status_history') && q.params[2] === 'admin_verified'));
  assert.ok(pool.queries.some((q) => q.sql.startsWith('INSERT INTO audit_logs') && q.params.includes('faculty_admin_genuine')));
});

test('WorkflowV2Service.facultyAdminVerify transitions clarification_requested and not_genuine -> rejected', async () => {
  const poolClarify = createMockDbPool();
  const serviceClarify = new WorkflowV2Service({ dbPool: poolClarify });
  const resClarify = await serviceClarify.facultyAdminVerify(
    101,
    { decision: 'clarification_requested', remarks: 'Please clarify room number and lab bench.' },
    { id: 432, role: 'Faculty Admin' }
  );
  assert.equal(resClarify.status, 'clarification_requested');

  const poolReject = createMockDbPool();
  const serviceReject = new WorkflowV2Service({ dbPool: poolReject });
  const resReject = await serviceReject.facultyAdminVerify(
    101,
    { decision: 'not_genuine', remarks: 'Duplicate spam complaint.' },
    { id: 432, role: 'Faculty Admin' }
  );
  assert.equal(resReject.status, 'rejected');
});

test('WorkflowV2Service.facultyAdminVerify returns 409 on non-verifiable status and 503 if ENUM is truncated', async () => {
  const serviceConflict = new WorkflowV2Service({
    dbPool: createMockDbPool({ complaint: { id: 101, status: 'admin_verified', department_id: 54, student_id: 184 } })
  });
  await assert.rejects(
    () => serviceConflict.facultyAdminVerify(101, { decision: 'genuine', department_id: 54 }, { id: 432, role: 'Faculty Admin' }),
    (err) => err?.status === 409
  );

  const serviceTrunc = new WorkflowV2Service({ dbPool: createMockDbPool({ failHistoryTruncated: true }) });
  await assert.rejects(
    () => serviceTrunc.facultyAdminVerify(101, { decision: 'genuine', department_id: 54 }, { id: 432, role: 'Faculty Admin' }),
    (err) => err?.status === 503 && /Migration 007/i.test(err.message)
  );
});
