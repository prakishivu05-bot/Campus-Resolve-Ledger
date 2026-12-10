import test from 'node:test';
import assert from 'node:assert/strict';

import { WorkflowV2Service } from '../src/services/workflow-v2.service.js';

function makeForwardingMockDb({ complaintDeptId = 10, deptActive = 1, hodExists = true } = {}) {
  const state = {
    complaints: [
      { id: 500, complaint_code: 'CLR-500', status: 'submitted', department_id: complaintDeptId, student_id: 6, reporter_user_id: 6 }
    ],
    departments: [
      { id: 10, department_name: 'CSE', is_active: deptActive, department_head_id: hodExists ? 2 : null },
      { id: 20, department_name: 'ECE', is_active: 1, department_head_id: 3 },
      { id: 30, department_name: 'NoHodDept', is_active: 1, department_head_id: null },
      { id: 40, department_name: 'InactiveDept', is_active: 0, department_head_id: 4 }
    ],
    users: [
      { id: 2, role: 'HOD', department_id: 10, is_active: 1, approval_status: 'approved' },
      { id: 3, role: 'HOD', department_id: 20, is_active: 1, approval_status: 'approved' },
      { id: 7, role: 'Management', department_id: null, is_active: 1, approval_status: 'approved' }
    ],
    notifications: [],
    managementRequests: [],
    audits: []
  };

  const conn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params = []) {
      if (sql.includes('FROM complaints WHERE id = ?')) {
        const found = state.complaints.find((c) => c.id === Number(params[0]));
        return [found ? [{ ...found }] : []];
      }
      if (sql.includes('FROM departments WHERE id = ?')) {
        const found = state.departments.find((d) => d.id === Number(params[0]));
        return [found ? [{ ...found }] : []];
      }
      if (sql.includes('FROM users u') && sql.includes('r.role_name IN')) {
        const deptParam = sql.includes('u.department_id = ?') ? Number(params[params.length - 1]) : null;
        const roleList = deptParam ? params.slice(0, -1) : params;
        return [
          state.users
            .filter((u) => u.is_active === 1 && u.approval_status === 'approved' && roleList.includes(u.role) && (!deptParam || u.department_id === deptParam))
            .map((u) => ({ id: u.id }))
        ];
      }
      if (sql.includes('UPDATE complaints')) {
        const c = state.complaints.find((x) => x.id === Number(params[4]));
        if (c) {
          c.status = params[0];
          c.department_id = params[1] || c.department_id;
        }
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO complaint_status_history')) return [{ insertId: 1 }];
      if (sql.includes('INSERT INTO audit_logs')) {
        state.audits.push({ action: params[3], new_values: params[5] });
        return [{ insertId: state.audits.length }];
      }
      if (sql.includes('INSERT INTO notifications')) {
        state.notifications.push({ recipient_user_id: params[0], params });
        return [{ insertId: state.notifications.length }];
      }
      return [[]];
    }
  };

  const dbPool = {
    async getConnection() { return conn; },
    query: conn.query
  };

  return { state, dbPool };
}

const facultyAdminUser = { id: 5, role: 'Faculty Admin', is_active: true };

test('1. Forwarding with existing complaint department succeeds and notifies matching HOD without touching Management', async () => {
  const { state, dbPool } = makeForwardingMockDb({ complaintDeptId: 10 });
  const wf = new WorkflowV2Service({ dbPool });

  const res = await wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Verified genuine' }, facultyAdminUser);
  assert.equal(res.status, 'admin_verified');
  assert.equal(res.departmentId, 10);
  assert.ok(state.notifications.some((n) => n.recipient_user_id === 2 && n.params.includes('complaint_forwarded_to_hod')));
  assert.equal(state.notifications.some((n) => n.recipient_user_id === 7), false);
  assert.equal(state.managementRequests.length, 0);
});

test('2. Forwarding unassigned complaint with selected department_id succeeds and assigns department', async () => {
  const { state, dbPool } = makeForwardingMockDb({ complaintDeptId: null });
  const wf = new WorkflowV2Service({ dbPool });

  const res = await wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Assigned to ECE', department_id: 20 }, facultyAdminUser);
  assert.equal(res.status, 'admin_verified');
  assert.equal(res.departmentId, 20);
  assert.equal(state.complaints[0].department_id, 20);
  assert.ok(state.notifications.some((n) => n.recipient_user_id === 3 && n.params.includes('complaint_forwarded_to_hod')));
  assert.equal(state.managementRequests.length, 0);
});

test('3. Missing department on unassigned complaint throws 400 validation error', async () => {
  const { dbPool } = makeForwardingMockDb({ complaintDeptId: null });
  const wf = new WorkflowV2Service({ dbPool });

  await assert.rejects(
    () => wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Verified' }, facultyAdminUser),
    (err) => err.status === 400 && err.message.includes('Department is required to forward a verified complaint to HOD.')
  );
});

test('4. Nonexistent or inactive department throws 400 error', async () => {
  const { dbPool } = makeForwardingMockDb({ complaintDeptId: null });
  const wf = new WorkflowV2Service({ dbPool });

  await assert.rejects(
    () => wf.facultyAdminVerify(500, { decision: 'genuine', department_id: 999 }, facultyAdminUser),
    (err) => err.status === 400 && err.message.includes('does not exist or is inactive')
  );

  await assert.rejects(
    () => wf.facultyAdminVerify(500, { decision: 'genuine', department_id: 40 }, facultyAdminUser),
    (err) => err.status === 400 && err.message.includes('does not exist or is inactive')
  );
});

test('5. Department with no eligible active HOD throws 400 error', async () => {
  const { dbPool } = makeForwardingMockDb({ complaintDeptId: null });
  const wf = new WorkflowV2Service({ dbPool });

  await assert.rejects(
    () => wf.facultyAdminVerify(500, { decision: 'genuine', department_id: 30 }, facultyAdminUser),
    (err) => err.status === 400 && err.message.includes('No eligible active HOD is assigned')
  );
});
