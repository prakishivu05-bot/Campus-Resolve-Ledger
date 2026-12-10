import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

import { AuthService } from '../src/services/auth.service.js';
import { UserService } from '../src/services/user.service.js';
import { createAuthenticateMiddleware } from '../src/middleware/authenticate.js';
import { authorizeRoles } from '../src/middleware/authorize.js';
import { signToken } from '../src/utils/jwt.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import * as userController from '../src/controllers/user.controller.js';

function createInMemoryUsersPool() {
  const roles = new Map([
    [1, { id: 1, role_name: 'Student' }],
    [2, { id: 2, role_name: 'Faculty' }],
    [3, { id: 3, role_name: 'HOD' }],
    [4, { id: 4, role_name: 'System Admin' }],
    [5, { id: 5, role_name: 'Faculty Admin' }],
    [6, { id: 6, role_name: 'Management' }]
  ]);
  const departments = new Map([[1, { id: 1, department_name: 'Computer Science & Engineering', is_active: true }]]);
  const users = new Map([
    [
      187,
      {
        id: 187,
        full_name: 'Campus Admin',
        email: 'admin.e2e@campus.edu',
        password_hash: '$2b$12$dummy',
        role_id: 4,
        department_id: null,
        phone: null,
        student_identifier: null,
        is_active: 1,
        approval_status: 'approved',
        created_at: new Date('2026-12-01T10:00:00Z'),
        updated_at: new Date('2026-12-01T10:00:00Z')
      }
    ]
  ]);
  const audits = [];
  let nextId = 200;
  const selectQueries = [];

  const runQuery = async (sql, params = []) => {
    const text = String(sql).trim();

    if (text.startsWith('SELECT') && text.includes('FROM users u') && text.includes('WHERE u.email = ?')) {
      selectQueries.push(text);
      const email = params[0];
      const u = Array.from(users.values()).find((x) => x.email === email);
      if (!u) return [[]];
      const role = roles.get(u.role_id);
      const dept = u.department_id ? departments.get(u.department_id) : null;
      return [
        [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            password_hash: u.password_hash,
            is_active: u.is_active,
            ...(text.includes('approval_status') ? { approval_status: u.approval_status } : {}),
            student_identifier: u.student_identifier,
            department_id: u.department_id,
            role: role.role_name,
            department_name: dept?.department_name || null
          }
        ]
      ];
    }

    if (text.startsWith('SELECT') && text.includes('FROM users u') && text.includes('WHERE u.id = ?')) {
      selectQueries.push(text);
      const u = users.get(Number(params[0]));
      if (!u) return [[]];
      const role = roles.get(u.role_id);
      const dept = u.department_id ? departments.get(u.department_id) : null;
      return [
        [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            is_active: u.is_active,
            ...(text.includes('approval_status') ? { approval_status: u.approval_status } : {}),
            student_identifier: u.student_identifier,
            department_id: u.department_id,
            role: role.role_name,
            department_name: dept?.department_name || null
          }
        ]
      ];
    }

    if (text.startsWith('SELECT id FROM users WHERE email = ?')) {
      const email = params[0];
      const u = Array.from(users.values()).find((x) => x.email === email);
      return [u ? [{ id: u.id }] : []];
    }

    if (text.startsWith('SELECT id, department_name FROM departments')) {
      const d = departments.get(Number(params[0]));
      return [d ? [d] : []];
    }

    if (text.startsWith('SELECT id, role_name FROM roles WHERE role_name IN')) {
      const match = Array.from(roles.values()).find((r) => params.includes(r.role_name));
      return [match ? [match] : []];
    }

    if (text.startsWith('INSERT INTO users')) {
      const [full_name, email, password_hash, role_id, department_id, phone] = params;
      const id = nextId++;
      users.set(id, {
        id,
        full_name,
        email,
        password_hash,
        role_id,
        department_id,
        phone,
        student_identifier: null,
        is_active: 0,
        approval_status: 'pending',
        created_at: new Date('2026-12-04T12:00:00Z'),
        updated_at: new Date('2026-12-04T12:00:00Z')
      });
      return [{ insertId: id }];
    }

    if (text.startsWith('INSERT INTO audit_logs')) {
      audits.push({ sql: text, params });
      return [{ insertId: audits.length }];
    }

    if (text.includes("WHERE u.approval_status = 'pending'")) {
      const pending = Array.from(users.values())
        .filter((u) => u.approval_status === 'pending')
        .map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          phone: u.phone,
          department_id: u.department_id,
          department_name: u.department_id ? departments.get(u.department_id)?.department_name : null,
          role: roles.get(u.role_id).role_name,
          is_active: u.is_active,
          approval_status: u.approval_status,
          created_at: u.created_at
        }));
      return [pending];
    }

    if (text.startsWith('UPDATE users') && text.includes('SET approval_status = ?')) {
      const [decision, nextActive, , remarks, userId] = params;
      const u = users.get(Number(userId));
      if (u) {
        u.approval_status = decision;
        u.is_active = nextActive;
        u.approval_remarks = remarks;
      }
      return [{ affectedRows: u ? 1 : 0 }];
    }

    return [[]];
  };

  return {
    users,
    audits,
    selectQueries,
    async query(sql, params) {
      return runQuery(sql, params);
    },
    async getConnection() {
      return {
        async beginTransaction() {},
        async commit() {},
        async rollback() {},
        release() {},
        query: runQuery
      };
    }
  };
}

test('Privileged registration, login approval gate, System Admin approval/rejection, and original password login', async () => {
  const pool = createInMemoryUsersPool();
  const originalPassword = 'StrongPassword@2026';

  // 1. Register Faculty Admin, HOD, and Management
  for (const [idx, role] of ['Faculty Admin', 'HOD', 'Management'].entries()) {
    const email = `${role.toLowerCase().replace(/\s+/g, '.')}@campus.edu`;
    const created = await AuthService.registerPrivilegedRole(
      {
        full_name: `Applicant ${role}`,
        email,
        password: originalPassword,
        phone: '9876543210',
        department_id: role === 'Management' ? null : 1,
        requested_role: role
      },
      pool
    );

    assert.equal(created.role, role);
    assert.equal(created.approval_status, 'pending');
    assert.equal('password_hash' in created, false);
    assert.equal('password' in created, false);

    // 2. Pending account MUST be blocked at login (and SQL query MUST select u.approval_status)
    await assert.rejects(
      () => AuthService.loginUser({ email, password: originalPassword }, pool),
      (err) => err.status === 403 && /pending System Admin approval/i.test(err.message)
    );
    assert.ok(pool.selectQueries.some((q) => q.includes('u.approval_status')));

    // Even if is_active were manually 1 while approval_status='pending', login must still block
    const stored = pool.users.get(created.id);
    stored.is_active = 1;
    await assert.rejects(
      () => AuthService.loginUser({ email, password: originalPassword }, pool),
      (err) => err.status === 403 && /pending System Admin approval/i.test(err.message)
    );
    stored.is_active = 0;
  }

  // 3. System Admin lists pending approvals with name, email, role, department, created_at, approval_status
  const pendingList = await UserService.listPendingApprovals(pool);
  assert.equal(pendingList.length, 3);
  for (const item of pendingList) {
    assert.ok(item.full_name);
    assert.ok(item.email);
    assert.ok(item.role);
    assert.ok(item.created_at);
    assert.equal(item.approval_status, 'pending');
    assert.equal('password_hash' in item, false);
  }

  // 4. Approve Faculty Admin & HOD; Reject Management
  const faUser = pendingList.find((u) => u.role === 'Faculty Admin');
  const mgmtUser = pendingList.find((u) => u.role === 'Management');

  const approvedFa = await UserService.reviewPrivilegedAccount(faUser.id, 'approved', 'Verified ID', { id: 187 }, null, pool);
  assert.equal(approvedFa.approval_status, 'approved');
  assert.equal(approvedFa.is_active, true);

  // Idempotency / duplicate conflict check
  await assert.rejects(
    () => UserService.reviewPrivilegedAccount(faUser.id, 'approved', 'Duplicate', { id: 187 }, null, pool),
    (err) => err.status === 409 && /already 'approved'/i.test(err.message)
  );

  // Reject Management
  const rejectedMgmt = await UserService.reviewPrivilegedAccount(mgmtUser.id, 'rejected', 'Unrecognized requester', { id: 187 }, null, pool);
  assert.equal(rejectedMgmt.approval_status, 'rejected');
  assert.equal(rejectedMgmt.is_active, false);

  // Duplicate reject conflict
  await assert.rejects(
    () => UserService.reviewPrivilegedAccount(mgmtUser.id, 'approved', 'Override', { id: 187 }, null, pool),
    (err) => err.status === 409 && /already 'rejected'/i.test(err.message)
  );

  // 5. Approved user logs in with original email & password
  const loginRes = await AuthService.loginUser({ email: faUser.email, password: originalPassword }, pool);
  assert.equal(loginRes.user.email, faUser.email);
  assert.equal(loginRes.user.role, 'Faculty Admin');
  assert.equal(loginRes.user.approval_status, 'approved');
  assert.ok(loginRes.token);

  // 6. Rejected user remains blocked at login
  await assert.rejects(
    () => AuthService.loginUser({ email: mgmtUser.email, password: originalPassword }, pool),
    (err) => err.status === 403 && /rejected by System Admin/i.test(err.message)
  );

  // Audit logs recorded for registrations, approvals, rejections
  assert.ok(pool.audits.some((a) => a.params.includes('privileged_account_approved')));
  assert.ok(pool.audits.some((a) => a.params.includes('privileged_account_rejected')));
});

test('Approval endpoints enforce strict System Admin authorization (403 for non-admin roles) and authenticate checks approval_status', async () => {
  const pool = createInMemoryUsersPool();
  const app = express();
  app.use(express.json());
  const authMw = createAuthenticateMiddleware(pool);
  app.get('/api/users/pending-approvals', authMw, authorizeRoles('Administrator', 'System Admin'), userController.listPendingApprovals);
  app.post('/api/users/:id/approve', authMw, authorizeRoles('Administrator', 'System Admin'), userController.approveAccount);
  app.use(errorHandler);

  // Add an active Faculty Admin user and a pending user for auth middleware check
  pool.users.set(201, {
    id: 201,
    full_name: 'Active FA',
    email: 'fa@campus.edu',
    password_hash: 'h',
    role_id: 5,
    department_id: 1,
    is_active: 1,
    approval_status: 'approved'
  });
  pool.users.set(202, {
    id: 202,
    full_name: 'Pending HOD',
    email: 'hod.pending@campus.edu',
    password_hash: 'h',
    role_id: 3,
    department_id: 1,
    is_active: 1,
    approval_status: 'pending'
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    const faToken = signToken({ userId: 201, role: 'Faculty Admin' });
    const pendingToken = signToken({ userId: 202, role: 'HOD' });

    // Non-System-Admin receives 403
    const res1 = await fetch(`http://127.0.0.1:${port}/api/users/pending-approvals`, {
      headers: { Authorization: `Bearer ${faToken}` }
    });
    assert.equal(res1.status, 403);

    // Pending user JWT is blocked by authenticate middleware via u.approval_status
    const res2 = await fetch(`http://127.0.0.1:${port}/api/users/pending-approvals`, {
      headers: { Authorization: `Bearer ${pendingToken}` }
    });
    assert.equal(res2.status, 403);
    assert.ok(pool.selectQueries.some((q) => q.includes('u.approval_status')));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
