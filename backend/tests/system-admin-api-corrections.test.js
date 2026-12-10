import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';

import { queryUsersSchema } from '../src/utils/user-validation.js';
import { UserService } from '../src/services/user.service.js';
import { AuditService } from '../src/services/audit.service.js';
import { getAdminAnalytics } from '../src/services/analytics.service.js';
import { queryAuditLogsSchema } from '../src/controllers/audit.controller.js';
import { createHealthRouter } from '../src/routes/health.routes.js';
import { authorizeRoles } from '../src/middleware/authorize.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import pool from '../src/config/database.js';

function startTestServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('User validation schema supports approval_status, privileged_only, and all six canonical + legacy roles', () => {
  const parsed = queryUsersSchema.parse({
    page: '1',
    limit: '20',
    role: 'Faculty Admin',
    approval_status: 'rejected',
    privileged_only: 'true'
  });
  assert.equal(parsed.role, 'Faculty Admin');
  assert.equal(parsed.approval_status, 'rejected');
  assert.equal(parsed.privileged_only, 'true');

  for (const role of ['Student', 'Staff', 'Faculty', 'Faculty Admin', 'Department Head', 'HOD', 'Management', 'Administrator', 'System Admin']) {
    assert.equal(queryUsersSchema.parse({ role }).role, role);
  }

  assert.throws(() => queryUsersSchema.parse({ approval_status: 'unknown' }));
  assert.throws(() => queryUsersSchema.parse({ extra_field: 'nope' }));
});

test('UserService.listUsers distinguishes pending, approved, rejected, and deactivated-approved accounts without exposing password_hash', async () => {
  const rows = [
    {
      id: 101,
      full_name: 'Pending FA',
      email: 'pending.fa@campus.edu',
      password_hash: '$2b$12$secret',
      role: 'Faculty Admin',
      department_id: 1,
      department_name: 'CSE',
      student_identifier: null,
      phone: '9876543210',
      is_active: 0,
      approval_status: 'pending',
      approved_at: null,
      approval_remarks: null,
      email_verified_at: null,
      created_at: new Date('2026-12-01T10:00:00Z'),
      updated_at: new Date('2026-12-01T10:00:00Z')
    },
    {
      id: 102,
      full_name: 'Rejected HOD',
      email: 'rejected.hod@campus.edu',
      password_hash: '$2b$12$secret2',
      role: 'HOD',
      department_id: 1,
      department_name: 'CSE',
      student_identifier: null,
      phone: '9876543211',
      is_active: 0,
      approval_status: 'rejected',
      approved_at: new Date('2026-12-02T10:00:00Z'),
      approval_remarks: 'Unverified department credentials',
      email_verified_at: null,
      created_at: new Date('2026-12-01T10:00:00Z'),
      updated_at: new Date('2026-12-02T10:00:00Z')
    },
    {
      id: 103,
      full_name: 'Deactivated Approved Mgmt',
      email: 'inactive.mgmt@campus.edu',
      password_hash: '$2b$12$secret3',
      role: 'Management',
      department_id: null,
      department_name: null,
      student_identifier: null,
      phone: '9876543212',
      is_active: 0,
      approval_status: 'approved',
      approved_at: new Date('2026-12-01T12:00:00Z'),
      approval_remarks: 'Approved by System Admin.',
      email_verified_at: null,
      created_at: new Date('2026-12-01T10:00:00Z'),
      updated_at: new Date('2026-12-03T10:00:00Z')
    }
  ];

  const seenQueries = [];
  const mockPool = {
    async query(sql, params = []) {
      seenQueries.push({ sql, params });
      let filtered = [...rows];
      if (sql.includes('u.approval_status = ?')) {
        const statusParam = params.find((p) => ['pending', 'approved', 'rejected'].includes(p));
        filtered = filtered.filter((r) => r.approval_status === statusParam);
      }
      if (sql.includes('COUNT(*) AS total')) {
        return [[{ total: filtered.length }]];
      }
      return [filtered];
    }
  };

  const rejectedRes = await UserService.listUsers({ approval_status: 'rejected', privileged_only: 'true' }, mockPool);
  assert.equal(rejectedRes.users.length, 1);
  assert.equal(rejectedRes.users[0].id, 102);
  assert.equal(rejectedRes.users[0].approval_status, 'rejected');
  assert.equal(rejectedRes.users[0].approval_remarks, 'Unverified department credentials');
  assert.equal('password_hash' in rejectedRes.users[0], false);
  assert.ok(seenQueries.some((q) => q.sql.includes("r.role_name IN ('Faculty Admin', 'HOD', 'Department Head', 'Management')")));

  const approvedRes = await UserService.listUsers({ approval_status: 'approved' }, mockPool);
  assert.equal(approvedRes.users.length, 1);
  assert.equal(approvedRes.users[0].id, 103);
  assert.equal(approvedRes.users[0].is_active, false);
  assert.equal(approvedRes.users[0].approval_status, 'approved');
});

test('getAdminAnalytics returns six-role by_role counts, 16 lifecycle statuses, and HOD-forwarded management_requests', async () => {
  const originalQuery = pool.query;
  pool.query = async (sql) => {
    if (sql.includes('AS clarification_requested')) {
      if (sql.includes('FROM management_requests')) {
        return [[{ total: 4, pending: 2, approved: 1, rejected: 0, clarification_requested: 1 }]];
      }
      return [[{
        total: 20,
        submitted: 3,
        clarification_requested: 2,
        admin_verified: 4,
        hod_verified: 2,
        management_pending: 2,
        management_approved: 1,
        management_rejected: 0,
        management_clarification: 1,
        under_review: 0,
        approved: 0,
        assigned: 1,
        in_progress: 1,
        awaiting_verification: 1,
        reopened: 1,
        resolved: 0,
        closed: 1,
        rejected: 0,
        resolved_or_closed: 1,
        high_severity: 5,
        medium_severity: 10,
        low_severity: 5,
        avg_resolution_hours: 12.5
      }]];
    }
    if (sql.includes('AS faculty_admins')) {
      return [[{
        total_users: 150,
        students: 120,
        staff: 15,
        faculty_admins: 3,
        hods: 6,
        managements: 4,
        admins: 2,
        active_users: 145
      }]];
    }
    if (sql.includes('FROM departments d')) return [[]];
    if (sql.includes('FROM categories cat')) return [[]];
    if (sql.includes('DATE_FORMAT(c.created_at')) return [[]];
    if (sql.includes('FROM commitments')) return [[{ total: 0, active: 0, fulfilled: 0, cancelled: 0, overdue: 0 }]];
    if (sql.includes('FROM deadline_extensions')) return [[{ total: 0, pending: 0, approved: 0, rejected: 0 }]];
    if (sql.includes('FROM resolutions')) return [[{ total: 0, submitted: 0, accepted: 0, disputed: 0 }]];
    if (sql.includes('FROM complaint_status_history')) return [[{ ever_reopened: 1, reopen_events: 2 }]];
    if (sql.includes('AS currently_reopened')) return [[{ currently_reopened: 1 }]];
    if (sql.includes('AS avg_hours')) return [[{ avg_hours: 4.5 }]];
    return [[]];
  };

  try {
    const result = await getAdminAnalytics();
    assert.deepEqual(result.user_counts.by_role, {
      Student: 120,
      Faculty: 15,
      'Faculty Admin': 3,
      HOD: 6,
      Management: 4,
      'System Admin': 2
    });
    assert.equal(result.user_counts.total_users, 150);
    assert.equal(result.complaint_totals.by_status.clarification_requested, 2);
    assert.equal(result.complaint_totals.by_status.admin_verified, 4);
    assert.equal(result.complaint_totals.by_status.hod_verified, 2);
    assert.equal(result.complaint_totals.by_status.management_pending, 2);
    assert.equal(result.complaint_totals.by_status.management_clarification, 1);
    assert.equal(result.management_requests.total, 4);
    assert.equal(result.management_requests.pending, 2);
  } finally {
    pool.query = originalQuery;
  }
});

test('AuditService.listAuditLogs filters, paginates, and strips sensitive keys from old_values/new_values', async () => {
  const mockPool = {
    async query(sql) {
      if (sql.includes('COUNT(*) AS total')) return [[{ total: 1 }]];
      return [[{
        id: 55,
        actor_user_id: 187,
        actor_name: 'Campus Admin',
        actor_email: 'admin.e2e@campus.edu',
        actor_role: 'System Admin',
        entity_type: 'user',
        entity_id: 201,
        action: 'privileged_account_approved',
        old_values: JSON.stringify({ approval_status: 'pending', password_hash: 'SECRET_HASH' }),
        new_values: JSON.stringify({ approval_status: 'approved', token: 'SECRET_TOKEN' }),
        created_at: new Date('2026-12-04T10:00:00Z')
      }]];
    }
  };

  const parsedQuery = queryAuditLogsSchema.parse({
    page: '1',
    limit: '20',
    role: 'System Admin',
    action: 'privileged_account_approved',
    search: 'admin'
  });
  const res = await AuditService.listAuditLogs(parsedQuery, mockPool);
  assert.equal(res.logs.length, 1);
  assert.equal(res.logs[0].outcome, 'Approved');
  assert.equal(res.logs[0].old_values.password_hash, undefined);
  assert.equal(res.logs[0].new_values.token, undefined);
  assert.equal(res.pagination.total, 1);
});

test('/api/health/system enforces System Admin role and reports DB, scheduler, storage, and disabled AI accurately', async () => {
  const app = express();
  app.use((req, _res, next) => {
    const roleHeader = req.headers['x-test-role'];
    if (roleHeader) {
      req.user = { id: 1, role: roleHeader };
    }
    next();
  });

  // Mount health route with authorizeRoles directly (skipping JWT lookup in unit test)
  const testHealthRouter = express.Router();
  const innerRouter = createHealthRouter({
    dbPool: { async query() { return [[{ '1': 1 }]]; } },
    scheduler: { _intervalId: null },
    storageDirs: ['C:\\nonexistent-crl-storage-check-dir'],
    aiStatusProvider: () => ({ enabled: false })
  });
  // Extract handler behavior by mounting authorizeRoles + inner handler simulation
  testHealthRouter.get('/system', (req, res, next) => {
    if (!req.user) return res.status(401).json({ success: false });
    next();
  }, authorizeRoles('Administrator', 'System Admin'), async (_req, res) => {
    // Call real innerRouter's route stack[0] directly
    const layer = innerRouter.stack.find((l) => l.route?.path === '/system');
    const finalHandler = layer.route.stack[layer.route.stack.length - 1].handle;
    return finalHandler(_req, res, (err) => { throw err; });
  });
  app.use('/api/health', testHealthRouter);
  app.use(errorHandler);

  const { server, baseUrl } = await startTestServer(app);
  try {
    const unauth = await fetch(`${baseUrl}/api/health/system`);
    assert.equal(unauth.status, 401);

    const forbidden = await fetch(`${baseUrl}/api/health/system`, {
      headers: { 'x-test-role': 'Faculty Admin' }
    });
    assert.equal(forbidden.status, 403);

    const ok = await fetch(`${baseUrl}/api/health/system`, {
      headers: { 'x-test-role': 'System Admin' }
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.data.api, 'healthy');
    assert.equal(body.data.database, 'connected');
    assert.equal(body.data.authentication, 'verified');
    assert.equal(body.data.scheduler, 'stopped');
    assert.equal(body.data.storage, 'unavailable');
    assert.deepEqual(body.data.ai, { enabled: false, status: 'disabled' });
  } finally {
    server.close();
  }
});
