import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { AuthService } from '../src/services/auth.service.js';
import { UserService } from '../src/services/user.service.js';
import { WorkflowV2Service } from '../src/services/workflow-v2.service.js';
import { createLifecycleV2Router } from '../src/routes/lifecycle-v2.routes.js';
import { isSameCanonicalRole } from '../src/utils/roles.js';

function makeSixRoleMockDb() {
  const state = {
    users: [
      { id: 1, full_name: 'System Admin', email: 'sys@t.edu', password_hash: '$2a$10$hash', role_id: 6, role: 'System Admin', department_id: null, is_active: 1, approval_status: 'approved' },
      { id: 2, full_name: 'HOD CSE', email: 'hod@t.edu', password_hash: '$2a$10$hash', role_id: 4, role: 'HOD', department_id: 10, is_active: 1, approval_status: 'approved' },
      { id: 3, full_name: 'HOD ECE', email: 'hodece@t.edu', password_hash: '$2a$10$hash', role_id: 4, role: 'HOD', department_id: 20, is_active: 1, approval_status: 'approved' },
      { id: 4, full_name: 'Faculty CSE', email: 'fac@t.edu', password_hash: '$2a$10$hash', role_id: 2, role: 'Faculty', department_id: 10, is_active: 1, approval_status: 'approved' },
      { id: 5, full_name: 'Faculty Admin', email: 'fa@t.edu', password_hash: '$2a$10$hash', role_id: 3, role: 'Faculty Admin', department_id: null, is_active: 1, approval_status: 'approved' },
      { id: 6, full_name: 'Student One', email: 'stud@t.edu', password_hash: '$2a$10$hash', role_id: 1, role: 'Student', department_id: 10, is_active: 1, approval_status: 'approved' },
      { id: 7, full_name: 'Management User', email: 'mgmt@t.edu', password_hash: '$2a$10$hash', role_id: 5, role: 'Management', department_id: null, is_active: 1, approval_status: 'approved' }
    ],
    roles: [
      { id: 1, role_name: 'Student' },
      { id: 2, role_name: 'Faculty' },
      { id: 3, role_name: 'Faculty Admin' },
      { id: 4, role_name: 'HOD' },
      { id: 5, role_name: 'Management' },
      { id: 6, role_name: 'System Admin' }
    ],
    complaints: [
      {
        id: 500,
        complaint_code: 'CLR-0500',
        student_id: 6,
        reporter_user_id: 6,
        reporter_role: 'Student',
        department_id: 10,
        title: 'Lab server power outage',
        description: 'Main lab UPS unit failed and needs replacement.',
        priority_level: 'high',
        status: 'submitted',
        current_assigned_to: null
      }
    ],
    managementRequests: [],
    progressNotes: [],
    resolutions: [
      { id: 900, complaint_id: 500, cycle_number: 1, submitted_by: 4, status: 'submitted' }
    ],
    verifications: [],
    statusHistory: [],
    notifications: [],
    audits: []
  };

  const queryImpl = async (sql, params = []) => {
    if (sql.includes('FROM users WHERE email = ?')) {
      const found = state.users.find((u) => u.email === params[0]);
      return [found ? [found] : []];
    }
    if (sql.includes('FROM users u') && sql.includes('WHERE u.email = ?')) {
      const found = state.users.find((u) => u.email === params[0]);
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM users u') && sql.includes('WHERE u.id = ?')) {
      const found = state.users.find((u) => u.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes("WHERE u.approval_status = 'pending'")) {
      return [state.users.filter((u) => u.approval_status === 'pending')];
    }
    if (sql.includes('FROM users u JOIN roles r') && sql.includes('r.role_name IN')) {
      const deptParam = sql.includes('u.department_id = ?') ? Number(params[params.length - 1]) : null;
      const roleList = deptParam ? params.slice(0, -1) : params;
      return [
        state.users
          .filter((u) => u.is_active && roleList.includes(u.role) && (!deptParam || u.department_id === deptParam))
          .map((u) => ({ id: u.id }))
      ];
    }
    if (sql.includes('FROM departments WHERE id = ?')) {
      return [[{ id: Number(params[0]), department_name: Number(params[0]) === 10 ? 'CSE' : 'ECE' }]];
    }
    if (sql.includes('FROM roles WHERE role_name IN')) {
      const lookup = params.length > 0 ? params : ['Faculty', 'Staff'];
      const found = state.roles.find((r) => lookup.includes(r.role_name));
      return [found ? [found] : []];
    }
    if (sql.includes('INSERT INTO users')) {
      const id = state.users.length + 1;
      const roleObj = state.roles.find((r) => r.id === Number(params[3]));
      const isPending = sql.includes("'pending'");
      state.users.push({
        id,
        full_name: params[0],
        email: params[1],
        password_hash: params[2],
        role_id: params[3],
        role: roleObj?.role_name || 'Faculty',
        department_id: params[4],
        phone: params[5],
        is_active: isPending ? 0 : 1,
        approval_status: isPending ? 'pending' : 'approved'
      });
      return [{ insertId: id }];
    }
    if (sql.includes('UPDATE users') && sql.includes('SET approval_status = ?')) {
      const u = state.users.find((x) => x.id === Number(params[4]));
      if (u) {
        u.approval_status = params[0];
        u.is_active = params[1];
      }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('FROM complaints c') || sql.includes('FROM complaints WHERE id = ?')) {
      const c = state.complaints.find((x) => x.id === Number(params[0]));
      return [c ? [{ ...c }] : []];
    }
    if (sql.includes('UPDATE complaints')) {
      const id = Number(params[params.length - 1]);
      const c = state.complaints.find((x) => x.id === id);
      if (c) c.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO management_requests')) {
      const id = state.managementRequests.length + 1;
      state.managementRequests.push({
        id,
        complaint_id: Number(params[0]),
        requested_by: Number(params[1]),
        request_reason: params[2],
        support_details: params[3],
        hod_clarification_response: params[4] || null,
        decision: 'pending',
        created_at: new Date().toISOString()
      });
      return [{ insertId: id }];
    }
    if (sql.includes('FROM management_requests mr')) {
      return [
        state.managementRequests.map((mr) => {
          const c = state.complaints.find((x) => x.id === mr.complaint_id) || {};
          return { ...mr, complaint_code: c.complaint_code, title: c.title, complaint_status: c.status };
        })
      ];
    }
    if (sql.includes('FROM management_requests WHERE id = ?')) {
      const mr = state.managementRequests.find((x) => x.id === Number(params[0]));
      return [mr ? [{ ...mr }] : []];
    }
    if (sql.includes('FROM management_requests WHERE complaint_id = ?')) {
      return [state.managementRequests.filter((x) => x.complaint_id === Number(params[0])).reverse()];
    }
    if (sql.includes('UPDATE management_requests')) {
      const mr = state.managementRequests.find((x) => x.id === Number(params[6]));
      if (mr) {
        mr.decision = params[0];
        mr.decision_by = params[1];
        mr.decision_notes = params[2];
        mr.sanctioned_amount = params[3];
        mr.sanctioned_resources = params[4];
        mr.release_details = params[5];
      }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO complaint_progress_notes')) {
      const id = state.progressNotes.length + 1;
      state.progressNotes.push({ id, complaint_id: Number(params[0]), author_user_id: Number(params[1]), note_text: params[3] });
      return [{ insertId: id }];
    }
    if (sql.includes('FROM complaint_progress_notes')) {
      return [state.progressNotes.filter((n) => n.complaint_id === Number(params[0]))];
    }
    if (sql.includes('FROM resolutions WHERE id = ?')) {
      const r = state.resolutions.find((x) => x.id === Number(params[0]));
      return [r ? [{ ...r }] : []];
    }
    if (sql.includes('FROM resolutions WHERE complaint_id = ?')) {
      return [state.resolutions.filter((x) => x.complaint_id === Number(params[0]))];
    }
    if (sql.includes('FROM resolution_verifications WHERE resolution_id = ?')) {
      return [state.verifications.filter((v) => v.resolution_id === Number(params[0]))];
    }
    if (sql.includes('INSERT INTO resolution_verifications')) {
      state.verifications.push({
        resolution_id: Number(params[0]),
        verified_by: Number(params[1]),
        verifier_role: params[2],
        verification_status: params[3],
        remarks: params[4]
      });
      return [{ insertId: state.verifications.length }];
    }
    if (sql.includes('UPDATE resolutions SET status = ?')) {
      const r = state.resolutions.find((x) => x.id === Number(params[1]));
      if (r) r.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO complaint_status_history')) {
      state.statusHistory.push({ complaint_id: params[0], previous_status: params[1], new_status: params[2], changed_by: params[3], remarks: params[4] });
      return [{ insertId: state.statusHistory.length }];
    }
    if (sql.includes('FROM complaint_status_history')) {
      return [state.statusHistory.filter((h) => h.complaint_id === Number(params[0]))];
    }
    if (sql.includes('INSERT INTO notifications')) {
      state.notifications.push({ recipient_user_id: params[0], complaint_id: params[1], notification_type: params[3], title: params[4], message: params[5] });
      return [{ insertId: state.notifications.length }];
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push(params);
      return [{ insertId: state.audits.length }];
    }
    return [[]];
  };

  return {
    state,
    dbPool: {
      query: queryImpl,
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: queryImpl
      })
    }
  };
}

describe('Task 71 — Six-Role Authorization, Account Approval & Management Routing (Mocked, Zero MySQL)', () => {
  test('1. Six-role alias separation: System Admin is NOT Faculty Admin, Staff maps to Faculty', () => {
    assert.equal(isSameCanonicalRole('System Admin', ['Administrator']), true);
    assert.equal(isSameCanonicalRole('Administrator', ['Faculty Admin']), false);
    assert.equal(isSameCanonicalRole('System Admin', ['Faculty Admin']), false);
    assert.equal(isSameCanonicalRole('Staff', ['Faculty']), true);
    assert.equal(isSameCanonicalRole('Department Head', ['HOD']), true);
    assert.equal(isSameCanonicalRole('Management', ['Management']), true);
  });

  test('2. Privileged registration enters pending state, blocks login until System Admin approves', async () => {
    const { state, dbPool } = makeSixRoleMockDb();

    // System Admin cannot be self-registered
    await assert.rejects(
      () =>
        AuthService.registerPrivilegedRole(
          { full_name: 'Bad', email: 'bad@t.edu', password: 'Password123!', phone: '9999999999', requested_role: 'System Admin' },
          dbPool
        ),
      (e) => e.status === 403
    );

    // Faculty registration works directly with phone
    const fac = await AuthService.registerFaculty(
      { full_name: 'Dr. Rao', email: 'rao@t.edu', password: 'Password123!', phone: '9876543210', department_id: 10 },
      dbPool
    );
    assert.equal(fac.role, 'Faculty');
    assert.equal(fac.approval_status, 'approved');

    // Privileged Faculty Admin request starts pending & inactive
    const pendingFa = await AuthService.registerPrivilegedRole(
      { full_name: 'Prof. Mehta', email: 'mehta@t.edu', password: 'Password123!', phone: '9876543211', requested_role: 'Faculty Admin' },
      dbPool
    );
    assert.equal(pendingFa.approval_status, 'pending');

    // Login fails while pending (403)
    await assert.rejects(
      () => AuthService.loginUser({ email: 'mehta@t.edu', password: 'Password123!' }, dbPool),
      (e) => e.status === 403 && e.message.includes('pending')
    );

    // System Admin approves -> login succeeds
    const pendingList = await UserService.listPendingApprovals(dbPool);
    assert.equal(pendingList.length, 1);
    const approved = await UserService.reviewPrivilegedAccount(pendingFa.id, 'approved', 'Verified ID', state.users[0], null, dbPool);
    assert.equal(approved.approval_status, 'approved');
    assert.equal(approved.is_active, true);

    const loginRes = await AuthService.loginUser({ email: 'mehta@t.edu', password: 'Password123!' }, dbPool);
    assert.ok(loginRes.token);
    assert.equal(loginRes.user.role, 'Faculty Admin');
  });

  test('3. Route A (HOD handles locally): zero Management requests or notifications', async () => {
    const { state, dbPool } = makeSixRoleMockDb();
    const wf = new WorkflowV2Service({ dbPool });

    // System Admin rejected on Faculty Admin verify (403)
    await assert.rejects(
      () => wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Valid' }, state.users[0]),
      (e) => e.status === 403
    );

    // Faculty Admin marks genuine -> forwarded to HOD
    const faRes = await wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Evidence verified' }, state.users[4]);
    assert.equal(faRes.status, 'admin_verified');

    // HOD retains locally (Route A)
    const hodRes = await wf.hodRoutingDecision(500, { route: 'handle_locally', remarks: 'Handled in CSE' }, state.users[1]);
    assert.equal(hodRes.status, 'hod_verified');
    assert.equal(state.managementRequests.length, 0);
    assert.equal(state.notifications.some((n) => n.recipient_user_id === 7), false); // Management NOT notified
  });

  test('4. Route B (HOD -> Management approve/reject/clarify), Faculty progress notes & 2-party closure', async () => {
    const { state, dbPool } = makeSixRoleMockDb();
    const wf = new WorkflowV2Service({ dbPool });

    await wf.facultyAdminVerify(500, { decision: 'clarification_requested', remarks: 'Need room number' }, state.users[4]);
    await wf.respondToClarification(500, { response: 'Room 204 CSE block' }, state.users[5]);
    await wf.facultyAdminVerify(500, { decision: 'genuine', remarks: 'Verified' }, state.users[4]);

    // HOD forwards to Management (Route B)
    const fwd = await wf.hodRoutingDecision(
      500,
      { route: 'request_management', remarks: 'Needs budget', support_details: 'Replace 5kVA UPS unit' },
      state.users[1]
    );
    assert.equal(fwd.status, 'management_pending');
    assert.equal(state.managementRequests.length, 1);
    assert.ok(state.notifications.some((n) => n.recipient_user_id === 7));

    // Management requests clarification -> HOD resubmits -> Management approves with sanction
    await wf.decideManagementRequest(
      fwd.managementRequestId,
      { decision: 'clarification_requested', decision_notes: 'Provide vendor quote' },
      state.users[6]
    );
    assert.equal(state.complaints[0].status, 'management_clarification');

    await wf.resubmitToManagement(500, { response: 'Quote attached: INR 45,000' }, state.users[1]);
    assert.equal(state.complaints[0].status, 'management_pending');

    const mgmtApprove = await wf.decideManagementRequest(
      2,
      { decision: 'approved', decision_notes: 'Sanctioned', sanctioned_amount: 45000, sanctioned_resources: '5kVA UPS', release_details: 'PO-2026-11' },
      state.users[6]
    );
    assert.equal(mgmtApprove.complaintStatus, 'management_approved');

    // Faculty assigned -> adds progress note -> resolution submitted -> 2-party confirmation (Reporter + HOD)
    state.complaints[0].current_assigned_to = 4;
    state.complaints[0].status = 'in_progress';
    const note = await wf.addProgressNote(500, { note_text: 'Installed new UPS and tested load.' }, state.users[3]);
    assert.equal(note.note_text, 'Installed new UPS and tested load.');

    state.complaints[0].status = 'awaiting_verification';
    const c1 = await wf.confirmAsTwoParties(900, { decision: 'accepted' }, state.users[5]); // Student reporter
    assert.equal(c1.isFinallyResolved, false);
    assert.equal(c1.awaitingRole, 'HOD');

    const c2 = await wf.confirmAsTwoParties(900, { decision: 'accepted' }, state.users[1]); // HOD
    assert.equal(c2.isFinallyResolved, true);
    assert.equal(c2.complaintStatus, 'closed');
  });

  test('5. HTTP /api/lifecycle/management/requests enforces strict Management role', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task71_six_role_secret_32_chars!';
    const users = {
      1: { id: 1, full_name: 'SysAdmin', email: 's@t.edu', is_active: 1, role: 'System Admin', department_id: null },
      7: { id: 7, full_name: 'Mgmt', email: 'm@t.edu', is_active: 1, role: 'Management', department_id: null }
    };
    pool.query = async (_sql, params) => [[users[params?.[0]]].filter(Boolean)];

    const { dbPool } = makeSixRoleMockDb();
    const app = express();
    app.use(express.json());
    app.use('/api/lifecycle', createLifecycleV2Router({ workflowV2: new WorkflowV2Service({ dbPool }) }));
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/api/lifecycle/management/requests`;

    try {
      const sysToken = signToken({ userId: 1, roleName: 'System Admin' });
      assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${sysToken}` } })).status, 403);

      const mgmtToken = signToken({ userId: 7, roleName: 'Management' });
      assert.equal((await fetch(url, { headers: { Authorization: `Bearer ${mgmtToken}` } })).status, 200);
    } finally {
      await new Promise((r) => server.close(r));
      process.env.JWT_SECRET = origSecret;
      pool.query = origQuery;
    }
  });
});
