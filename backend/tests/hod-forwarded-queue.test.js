import test from 'node:test';
import assert from 'node:assert/strict';
import { ComplaintService } from '../src/services/complaint.service.js';
import { WorkflowV2Service } from '../src/services/workflow-v2.service.js';

test('ComplaintService.getComplaints scopes HOD (canonical HOD role) to own department_id and returns admin_verified complaints', async () => {
  const capturedQueries = [];
  const mockPool = {
    async query(sql, params = []) {
      const normalized = String(sql).replace(/\s+/g, ' ').trim();
      capturedQueries.push({ sql: normalized, params });

      if (normalized.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[{ COLUMN_NAME: 'reporter_user_id' }, { COLUMN_NAME: 'is_confidential' }]];
      }
      if (normalized.startsWith('SELECT COUNT(DISTINCT c.id) AS totalCount')) {
        return [[{ totalCount: 1 }]];
      }
      if (normalized.includes('FROM complaints c')) {
        return [[
          {
            id: 501,
            complaint_code: 'CMP-2026-FWD1',
            status: 'admin_verified',
            department_id: 54,
            department_name: 'Computer Science & Engineering',
            student_id: 184,
            reporter_user_id: 184
          }
        ]];
      }
      return [[]];
    }
  };

  const result = await ComplaintService.getComplaints(
    { id: 186, role: 'HOD', department_id: 54 },
    { page: 1, limit: 10 },
    mockPool
  );

  assert.equal(result.complaints.length, 1);
  assert.equal(result.complaints[0].status, 'admin_verified');
  assert.equal(result.complaints[0].department_id, 54);
  const countQuery = capturedQueries.find((q) => q.sql.startsWith('SELECT COUNT(DISTINCT c.id)'));
  assert.ok(countQuery.sql.includes('(c.department_id = ? OR c.student_id = ?)'));
  assert.deepEqual(countQuery.params, [54, 186]);
});

test('WorkflowV2Service.hodRoutingDecision allows matching-dept HOD on admin_verified and rejects other-dept HOD with 403', async () => {
  const createPool = (complaint) => {
    const conn = {
      async beginTransaction() {},
      async commit() {},
      async rollback() {},
      release() {},
      async query(sql) {
        const normalized = String(sql).replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('SELECT * FROM complaints WHERE id = ? FOR UPDATE')) {
          return [[complaint]];
        }
        return [{ insertId: 1, affectedRows: 1 }];
      }
    };
    return {
      async getConnection() { return conn; },
      async query() { return [[]]; }
    };
  };

  const complaintDept54 = {
    id: 501,
    complaint_code: 'CMP-2026-FWD1',
    status: 'admin_verified',
    department_id: 54,
    student_id: 184,
    reporter_user_id: 184
  };

  const svcOk = new WorkflowV2Service({ dbPool: createPool(complaintDept54) });
  const localRes = await svcOk.hodRoutingDecision(
    501,
    { route: 'handle_locally', remarks: 'Assigned within CSE' },
    { id: 186, role: 'HOD', department_id: 54 }
  );
  assert.equal(localRes.status, 'hod_verified');

  const svcMgmt = new WorkflowV2Service({ dbPool: createPool(complaintDept54) });
  const mgmtRes = await svcMgmt.hodRoutingDecision(
    501,
    { route: 'request_management', remarks: 'Needs central budget', support_details: 'Replace 4 lab AC units' },
    { id: 186, role: 'HOD', department_id: 54 }
  );
  assert.equal(mgmtRes.status, 'management_pending');

  const svcWrongDept = new WorkflowV2Service({ dbPool: createPool(complaintDept54) });
  await assert.rejects(
    () =>
      svcWrongDept.hodRoutingDecision(
        501,
        { route: 'handle_locally', remarks: 'Should fail' },
        { id: 125, role: 'HOD', department_id: 38 }
      ),
    (err) => err?.status === 403
  );
});
