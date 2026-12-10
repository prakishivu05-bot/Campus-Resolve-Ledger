import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

import authRoutes from '../src/routes/auth.routes.js';
import userRoutes from '../src/routes/user.routes.js';
import { createLifecycleV2Router } from '../src/routes/lifecycle-v2.routes.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import pool from '../src/config/database.js';
import { hashPassword } from '../src/utils/password.js';

/**
 * Full HTTP Express integration test for Journeys A (Faculty Admin), B (HOD), and C (Management)
 * using real Express routes, Zod validation, bcrypt hashing/comparison, JWT signing/verification,
 * authenticate & authorizeRoles middleware, and role-boundary checks.
 */
function attachInMemoryPoolStubs(targetPool) {
  const roles = new Map([
    [1, { id: 1, role_name: 'Student' }],
    [2, { id: 2, role_name: 'Faculty' }],
    [3, { id: 3, role_name: 'HOD' }],
    [4, { id: 4, role_name: 'System Admin' }],
    [5, { id: 5, role_name: 'Faculty Admin' }],
    [6, { id: 6, role_name: 'Management' }]
  ]);
  const departments = new Map([[1, { id: 1, department_name: 'Computer Science & Engineering', is_active: true }]]);
  const users = new Map();
  let nextId = 300;

  const queryFn = async (sql, params = []) => {
    const text = String(sql).trim();

    if (text.startsWith('SELECT id FROM users WHERE email = ?')) {
      const u = Array.from(users.values()).find((x) => x.email === params[0]);
      return [u ? [{ id: u.id }] : []];
    }
    if (text.startsWith('SELECT id, department_name FROM departments')) {
      const d = departments.get(Number(params[0]));
      return [d ? [d] : []];
    }
    if (text.startsWith('SELECT id, role_name FROM roles WHERE role_name IN')) {
      const r = Array.from(roles.values()).find((x) => params.includes(x.role_name));
      return [r ? [r] : []];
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
        approved_by: null,
        approved_at: null,
        approval_remarks: null,
        created_at: new Date('2026-12-04T12:30:00Z'),
        updated_at: new Date('2026-12-04T12:30:00Z')
      });
      return [{ insertId: id }];
    }
    if (text.startsWith('SELECT') && text.includes('FROM users u') && text.includes('WHERE u.email = ?')) {
      const u = Array.from(users.values()).find((x) => x.email === params[0]);
      if (!u) return [[]];
      return [
        [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            password_hash: u.password_hash,
            is_active: u.is_active,
            approval_status: u.approval_status,
            student_identifier: u.student_identifier,
            department_id: u.department_id,
            role: roles.get(u.role_id).role_name,
            department_name: u.department_id ? departments.get(u.department_id).department_name : null
          }
        ]
      ];
    }
    if (text.startsWith('SELECT') && text.includes('FROM users u') && text.includes('WHERE u.id = ?')) {
      const u = users.get(Number(params[0]));
      if (!u) return [[]];
      return [
        [
          {
            id: u.id,
            full_name: u.full_name,
            email: u.email,
            is_active: u.is_active,
            approval_status: u.approval_status,
            student_identifier: u.student_identifier,
            department_id: u.department_id,
            role: roles.get(u.role_id).role_name,
            department_name: u.department_id ? departments.get(u.department_id).department_name : null
          }
        ]
      ];
    }
    if (text.includes("WHERE u.approval_status = 'pending'")) {
      const list = Array.from(users.values())
        .filter((u) => u.approval_status === 'pending')
        .map((u) => ({
          id: u.id,
          full_name: u.full_name,
          email: u.email,
          phone: u.phone,
          department_id: u.department_id,
          department_name: u.department_id ? departments.get(u.department_id).department_name : null,
          role: roles.get(u.role_id).role_name,
          is_active: u.is_active,
          approval_status: u.approval_status,
          created_at: u.created_at
        }));
      return [list];
    }
    if (text.startsWith('UPDATE users') && text.includes('SET approval_status = ?')) {
      const [decision, nextActive, actorId, remarks, userId] = params;
      const u = users.get(Number(userId));
      if (u) {
        u.approval_status = decision;
        u.is_active = nextActive;
        u.approved_by = actorId;
        u.approved_at = new Date();
        u.approval_remarks = remarks;
        u.updated_at = new Date();
      }
      return [{ affectedRows: u ? 1 : 0 }];
    }
    if (text.startsWith('INSERT INTO audit_logs')) {
      return [{ insertId: 1 }];
    }
    return [[]];
  };

  targetPool.query = queryFn;
  targetPool.execute = queryFn;
  targetPool.getConnection = async () => ({
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    query: queryFn
  });

  return { users };
}

test('Stage 4 — Journeys A (Faculty Admin), B (HOD), and C (Management) end-to-end HTTP integration', async () => {
  const originalQuery = pool.query;
  const originalExecute = pool.execute;
  const originalGetConn = pool.getConnection;

  const { users } = attachInMemoryPoolStubs(pool);
  const adminPwd = 'SystemAdmin#2026!';
  const adminHash = await hashPassword(adminPwd);
  users.set(187, {
    id: 187,
    full_name: 'Campus Admin',
    email: 'admin.e2e@campus.edu',
    password_hash: adminHash,
    role_id: 4,
    department_id: null,
    phone: null,
    student_identifier: null,
    is_active: 1,
    approval_status: 'approved',
    created_at: new Date('2026-12-01T10:00:00Z'),
    updated_at: new Date('2026-12-01T10:00:00Z')
  });

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use(
    '/api/lifecycle',
    createLifecycleV2Router({
      workflowV2: {
        facultyAdminVerify: async () => ({ ok: true }),
        hodRoutingDecision: async () => ({ ok: true }),
        listManagementRequests: async () => []
      }
    })
  );
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. System Admin logs in
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin.e2e@campus.edu', password: adminPwd })
    });
    assert.equal(adminLoginRes.status, 200);
    const adminToken = (await adminLoginRes.json()).data.token;

    const journeys = [
      { role: 'Faculty Admin', email: 'fa.journey@campus.edu', pwd: 'FaPassword#2026', deptId: 1, allowedUrl: '/api/lifecycle/complaints/1/faculty-admin-verify', method: 'POST', forbiddenUrls: ['/api/lifecycle/management/requests', '/api/users/pending-approvals'] },
      { role: 'HOD', email: 'hod.journey@campus.edu', pwd: 'HodPassword#2026', deptId: 1, allowedUrl: '/api/lifecycle/complaints/1/hod-decision', method: 'POST', forbiddenUrls: ['/api/lifecycle/management/requests', '/api/users/pending-approvals'] },
      { role: 'Management', email: 'mgmt.journey@campus.edu', pwd: 'MgmtPassword#2026', deptId: null, allowedUrl: '/api/lifecycle/management/requests', method: 'GET', forbiddenUrls: ['/api/users/pending-approvals', '/api/lifecycle/complaints/1/faculty-admin-verify'] }
    ];

    for (const j of journeys) {
      // Step 1: Register
      const regRes = await fetch(`${baseUrl}/api/auth/register-privileged`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: `Journey ${j.role}`,
          email: j.email,
          password: j.pwd,
          phone: '9876543210',
          requested_role: j.role,
          ...(j.deptId ? { department_id: j.deptId } : {})
        })
      });
      assert.equal(regRes.status, 201);
      const regJson = await regRes.json();
      const userId = regJson.data.user.id;
      assert.equal(regJson.data.user.approval_status, 'pending');
      assert.equal('password_hash' in regJson.data.user, false);

      const storedBefore = { ...users.get(userId) };
      assert.ok(storedBefore.password_hash.startsWith('$2'));

      // Step 3-4: Login denied before approval
      const preLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: j.email, password: j.pwd })
      });
      assert.equal(preLoginRes.status, 403);
      const preLoginJson = await preLoginRes.json();
      assert.match(preLoginJson.message, /pending System Admin approval/i);

      // Step 5-6: System Admin sees pending user and approves
      const listRes = await fetch(`${baseUrl}/api/users/pending-approvals`, {
        headers: { Authorization: `Bearer ${adminToken}` }
      });
      assert.equal(listRes.status, 200);
      const listJson = await listRes.json();
      assert.ok(listJson.data.users.some((u) => u.id === userId && u.approval_status === 'pending'));

      const approveRes = await fetch(`${baseUrl}/api/users/${userId}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ remarks: 'Verified credentials' })
      });
      assert.equal(approveRes.status, 200);

      // Verify password_hash, email, full_name, role_id were NOT altered during approval
      const storedAfter = users.get(userId);
      assert.equal(storedAfter.password_hash, storedBefore.password_hash);
      assert.equal(storedAfter.email, storedBefore.email);
      assert.equal(storedAfter.full_name, storedBefore.full_name);
      assert.equal(storedAfter.role_id, storedBefore.role_id);
      assert.equal(storedAfter.approval_status, 'approved');
      assert.equal(storedAfter.is_active, 1);

      // Step 7-8: Login with EXACT original email & password + backend route authorization
      const postLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: j.email, password: j.pwd })
      });
      assert.equal(postLoginRes.status, 200);
      const postLoginJson = await postLoginRes.json();
      assert.equal(postLoginJson.data.user.role, j.role);
      assert.equal(postLoginJson.data.user.email, j.email);
      const userToken = postLoginJson.data.token;

      // Authorized route succeeds
      const allowedRes = await fetch(`${baseUrl}${j.allowedUrl}`, {
        method: j.method,
        headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
        ...(j.method === 'POST' ? { body: JSON.stringify({}) } : {})
      });
      assert.equal(allowedRes.status, 200);

      // Cross-role protected routes return 403
      for (const forbiddenPath of j.forbiddenUrls) {
        const method = forbiddenPath.includes('faculty-admin-verify') ? 'POST' : 'GET';
        const forbRes = await fetch(`${baseUrl}${forbiddenPath}`, {
          method,
          headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
          ...(method === 'POST' ? { body: JSON.stringify({}) } : {})
        });
        assert.equal(forbRes.status, 403);
      }
    }

    // Verify rejected account cannot log in
    const rejReg = await fetch(`${baseUrl}/api/auth/register-privileged`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Rejected Applicant',
        email: 'rejected.journey@campus.edu',
        password: 'RejPassword#2026',
        phone: '9876543210',
        requested_role: 'Management'
      })
    });
    const rejId = (await rejReg.json()).data.user.id;
    const rejRes = await fetch(`${baseUrl}/api/users/${rejId}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ remarks: 'Not authorized' })
    });
    assert.equal(rejRes.status, 200);

    const rejLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'rejected.journey@campus.edu', password: 'RejPassword#2026' })
    });
    assert.equal(rejLogin.status, 403);
    assert.match((await rejLogin.json()).message, /rejected by System Admin/i);

    // Duplicate email -> 409 Conflict
    const dupReg = await fetch(`${baseUrl}/api/auth/register-privileged`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Duplicate FA',
        email: 'fa.journey@campus.edu',
        password: 'FaPassword#2026',
        phone: '9876543210',
        requested_role: 'Faculty Admin'
      })
    });
    assert.equal(dupReg.status, 409);

    // Invalid registration data (missing phone / unexpected field) -> 400 Bad Request
    const badReg = await fetch(`${baseUrl}/api/auth/register-privileged`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Bad Applicant',
        email: 'bad@campus.edu',
        password: 'BadPassword#2026',
        requested_role: 'Faculty Admin'
      })
    });
    assert.equal(badReg.status, 400);

    // Invalid password on approved account -> 401 Unauthorized
    const badPwdLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'fa.journey@campus.edu', password: 'WrongPassword#999' })
    });
    assert.equal(badPwdLogin.status, 401);
  } finally {
    pool.query = originalQuery;
    pool.execute = originalExecute;
    pool.getConnection = originalGetConn;
    await new Promise((resolve) => server.close(resolve));
  }
});
