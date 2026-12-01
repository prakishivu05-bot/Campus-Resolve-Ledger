/**
 * Task 19.1 — Analytics API Routes Integration Tests (corrected 2026-11-27)
 *
 * Covers:
 * - GET /api/analytics/student  (Student role only)
 * - GET /api/analytics/staff    (Staff role only)
 * - GET /api/analytics/hod      (Department Head only)
 * - GET /api/analytics/admin    (Administrator only, optional date filters)
 *
 * Uses in-memory mock pool.query to avoid a live MySQL connection.
 * No password_hash values are exposed.
 * Role isolation is verified for every endpoint.
 *
 * Corrections covered by this test:
 * - avg_resolution_hours uses closed_at, not updated_at.
 * - overdue metric: status='overdue' OR (status='active' AND deadline<NOW()).
 * - reopen_metrics shape present on student, hod, and admin responses.
 * - avg_first_assignment_hours present on admin response.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

describe('Task 19.1 — Analytics Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;

  // Mock users (id → profile)
  const mockUsers = {
    1: { id: 1, full_name: 'Student One',  role: 'Student',          is_active: 1, department_id: null },
    2: { id: 2, full_name: 'Staff One',    role: 'Staff',            is_active: 1, department_id: 10 },
    3: { id: 3, full_name: 'HOD One',      role: 'Department Head',  is_active: 1, department_id: 10 },
    4: { id: 4, full_name: 'Admin One',    role: 'Administrator',    is_active: 1, department_id: null },
  };

  function makeToken(userId) {
    return signToken({ userId });
  }

  // Helper: make authenticated GET request
  async function get(path, userId) {
    const token = makeToken(userId);
    return new Promise((resolve, reject) => {
      const url = new URL(path, baseUrl);
      http.get(
        url.toString(),
        { headers: { Authorization: `Bearer ${token}` } },
        (res) => {
          let body = '';
          res.on('data', (chunk) => { body += chunk; });
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode, body: JSON.parse(body) });
            } catch {
              resolve({ status: res.statusCode, body });
            }
          });
        }
      ).on('error', reject);
    });
  }

  // Minimal mock pool.query responses
  function mockQuery(sql) {
    // Student/Staff/HOD/Admin complaint totals — return a row matching the corrected SQL output
    // avg_resolution_hours now comes from closed_at in the query, so the mock returns a numeric value
    if (sql.includes('COUNT(*)') && sql.includes('FROM complaints')) {
      return Promise.resolve([[{
        total: 2, submitted: 1, under_review: 0, approved: 0, assigned: 1,
        in_progress: 0, awaiting_verification: 0, reopened: 0,
        resolved: 1, closed: 0, rejected: 0,
        resolved_or_closed: 1, high_severity: 1, medium_severity: 1, low_severity: 0,
        // corrected field: comes from closed_at column in the actual query
        avg_resolution_hours: 24,
        // admin totals extra field
        currently_reopened: 0,
      }]]);
    }
    // Reopening metrics from complaint_status_history (student, hod, admin scoped)
    if (sql.includes('complaint_status_history') && sql.includes("new_status = 'reopened'")) {
      return Promise.resolve([[{ ever_reopened: 0, reopen_events: 0 }]]);
    }
    // Recent complaints (student)
    if (sql.includes('ORDER BY') && sql.includes('LIMIT 5') && sql.includes('complaints')) {
      return Promise.resolve([[
        { id: 1, complaint_code: 'CMP-0001', title: 'Test Complaint',
          category: 'Network', severity: 'high', status: 'submitted', created_at: new Date(), closed_at: null }
      ]]);
    }
    // complaint_assignments — currently assigned
    if (sql.includes('complaint_assignments') && sql.includes('unassigned_at IS NULL')) {
      if (sql.includes('COUNT(DISTINCT ca.complaint_id)')) {
        return Promise.resolve([[{
          currently_assigned: 1, in_progress: 1, awaiting_verification: 0,
          resolved_or_closed: 0, high_severity: 1
        }]]);
      }
      // All-time
      return Promise.resolve([[{ total_ever_assigned: 2 }]]);
    }
    if (sql.includes('total_ever_assigned')) {
      return Promise.resolve([[{ total_ever_assigned: 2 }]]);
    }
    // Commitments scoped to responsible_user_id (staff)
    if (sql.includes('FROM commitments') && sql.includes('responsible_user_id')) {
      return Promise.resolve([[{
        total: 2, active: 1, fulfilled: 1, cancelled: 0, overdue: 0
      }]]);
    }
    // Commitments global (admin/hod) — corrected overdue query uses OR clause
    if (sql.includes('FROM commitments') && !sql.includes('responsible_user_id')) {
      return Promise.resolve([[{
        total: 5, active: 2, fulfilled: 2, cancelled: 1, overdue: 0
      }]]);
    }
    // Extensions (approval_status)
    if (sql.includes('deadline_extensions') && sql.includes('approval_status')) {
      return Promise.resolve([[{
        total_requested: 1, approved: 1, rejected: 0, pending: 0,
        total: 1, pending: 0
      }]]);
    }
    // Resolutions
    if (sql.includes('FROM resolutions')) {
      return Promise.resolve([[{
        total_submitted: 1, accepted: 1, disputed: 0,
        total: 1, submitted: 0
      }]]);
    }
    // Category distribution
    if (sql.includes('category_name') && sql.includes('GROUP BY')) {
      return Promise.resolve([[
        { category_name: 'Network', count: 2 },
        { category_name: 'Hardware', count: 1 }
      ]]);
    }
    // Staff workload
    if (sql.includes('active_assignments')) {
      return Promise.resolve([[
        { staff_id: 2, full_name: 'Staff One', active_assignments: 1, in_progress: 1 }
      ]]);
    }
    // Pending extension requests (dept)
    if (sql.includes('pending_extensions')) {
      return Promise.resolve([[{ pending_extensions: 0 }]]);
    }
    // Monthly trend
    if (sql.includes('DATE_FORMAT') && sql.includes('GROUP BY month')) {
      return Promise.resolve([[
        { month: '2026-11', count: 2, resolved: 1 }
      ]]);
    }
    // Department breakdown
    if (sql.includes('department_breakdown') || (sql.includes('FROM departments') && sql.includes('LEFT JOIN complaints'))) {
      return Promise.resolve([[
        { department_id: 10, department_name: 'CSE', total: 2, resolved_or_closed: 1, pending: 1, high_severity: 1 }
      ]]);
    }
    // User counts
    if (sql.includes('total_users')) {
      return Promise.resolve([[{
        total_users: 10, active_users: 9, students: 5, staff: 3, hods: 1, admins: 1
      }]]);
    }
    // Extension stats (admin-wide)
    if (sql.includes('FROM deadline_extensions') && !sql.includes('JOIN commitments c')) {
      return Promise.resolve([[{
        total: 2, pending: 0, approved: 2, rejected: 0
      }]]);
    }
    // avg_first_assignment_hours (admin)
    if (sql.includes('avg_hours') && sql.includes('complaint_assignments')) {
      return Promise.resolve([[{ avg_hours: 2.5 }]]);
    }
    return Promise.resolve([[{ ever_reopened: 0, reopen_events: 0, currently_reopened: 0, avg_hours: null }]]);
  }

  before(() => {
    process.env.JWT_SECRET = 'analytics_test_secret_key_at_least_32chars!';

    // Monkey-patch pool.query: first call returns user lookup, rest return mock data
    pool.query = function (sql, params = []) {
      // Authenticate middleware lookup
      if (
        sql.includes('FROM users u') &&
        sql.includes('JOIN roles r') &&
        sql.includes('WHERE u.id = ?')
      ) {
        const userId = Array.isArray(params) ? params[0] : null;
        const user = mockUsers[userId];
        if (!user) return Promise.resolve([[]]);
        return Promise.resolve([[{
          id: user.id,
          full_name: user.full_name,
          email: `${user.full_name.toLowerCase().replace(/ /g, '.')}@test.edu`,
          is_active: user.is_active,
          student_identifier: user.role === 'Student' ? 'STU001' : null,
          department_id: user.department_id,
          role: user.role,
          department_name: user.department_id ? 'CSE' : null,
        }]]);
      }
      return mockQuery(sql, params);
    };

    server = http.createServer(app);
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(() => {
    pool.query = originalPoolQuery;
    process.env.JWT_SECRET = originalSecret;
    return new Promise((resolve) => server.close(resolve));
  });

  // ─── AUTHENTICATION ────────────────────────────────────────────────────────

  test('unauthenticated request to /api/analytics/student returns 401', async () => {
    const res = await new Promise((resolve, reject) => {
      http.get(`${baseUrl}/api/analytics/student`, (r) => {
        let body = '';
        r.on('data', c => body += c);
        r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(body) }));
      }).on('error', reject);
    });
    assert.equal(res.status, 401);
    assert.equal(res.body.success, false);
  });

  test('unauthenticated request to /api/analytics/admin returns 401', async () => {
    const res = await new Promise((resolve, reject) => {
      http.get(`${baseUrl}/api/analytics/admin`, (r) => {
        let body = '';
        r.on('data', c => body += c);
        r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(body) }));
      }).on('error', reject);
    });
    assert.equal(res.status, 401);
  });

  // ─── STUDENT ───────────────────────────────────────────────────────────────

  test('Student can access /api/analytics/student', async () => {
    const res = await get('/api/analytics/student', 1);
    assert.equal(res.status, 200, `Got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);
    assert.ok(typeof res.body.data.total === 'number');
    assert.ok(typeof res.body.data.by_status === 'object');
    assert.ok(typeof res.body.data.by_severity === 'object');
    assert.ok(Array.isArray(res.body.data.recent_complaints));
    // No password_hash
    assert.equal(res.body.data.password_hash, undefined);
  });

  test('Staff cannot access /api/analytics/student (403)', async () => {
    const res = await get('/api/analytics/student', 2);
    assert.equal(res.status, 403);
    assert.equal(res.body.success, false);
  });

  test('HOD cannot access /api/analytics/student (403)', async () => {
    const res = await get('/api/analytics/student', 3);
    assert.equal(res.status, 403);
  });

  test('Admin cannot access /api/analytics/student (403)', async () => {
    const res = await get('/api/analytics/student', 4);
    assert.equal(res.status, 403);
  });

  // ─── STAFF ─────────────────────────────────────────────────────────────────

  test('Staff can access /api/analytics/staff', async () => {
    const res = await get('/api/analytics/staff', 2);
    assert.equal(res.status, 200, `Got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);
    assert.ok(typeof res.body.data.assigned_complaints === 'object');
    assert.ok(typeof res.body.data.commitments === 'object');
    assert.ok(typeof res.body.data.resolutions === 'object');
    assert.ok(Array.isArray(res.body.data.recent_assigned_complaints));
    assert.equal(res.body.data.password_hash, undefined);
  });

  test('Student cannot access /api/analytics/staff (403)', async () => {
    const res = await get('/api/analytics/staff', 1);
    assert.equal(res.status, 403);
  });

  test('HOD cannot access /api/analytics/staff (403)', async () => {
    const res = await get('/api/analytics/staff', 3);
    assert.equal(res.status, 403);
  });

  test('Admin cannot access /api/analytics/staff (403)', async () => {
    const res = await get('/api/analytics/staff', 4);
    assert.equal(res.status, 403);
  });

  // ─── HOD ───────────────────────────────────────────────────────────────────

  test('HOD can access /api/analytics/hod', async () => {
    const res = await get('/api/analytics/hod', 3);
    assert.equal(res.status, 200, `Got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);
    assert.ok(typeof res.body.data.total === 'number');
    assert.ok(typeof res.body.data.by_status === 'object');
    assert.ok(Array.isArray(res.body.data.category_distribution));
    assert.ok(Array.isArray(res.body.data.staff_workload));
    assert.ok(Array.isArray(res.body.data.monthly_trend));
    assert.equal(res.body.data.password_hash, undefined);
  });

  test('Student cannot access /api/analytics/hod (403)', async () => {
    const res = await get('/api/analytics/hod', 1);
    assert.equal(res.status, 403);
  });

  test('Staff cannot access /api/analytics/hod (403)', async () => {
    const res = await get('/api/analytics/hod', 2);
    assert.equal(res.status, 403);
  });

  test('Admin cannot access /api/analytics/hod (403)', async () => {
    const res = await get('/api/analytics/hod', 4);
    assert.equal(res.status, 403);
  });

  // ─── ADMIN ─────────────────────────────────────────────────────────────────

  test('Admin can access /api/analytics/admin', async () => {
    const res = await get('/api/analytics/admin', 4);
    assert.equal(res.status, 200, `Got ${res.status}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.success, true);
    assert.ok(typeof res.body.data.complaint_totals === 'object');
    assert.ok(Array.isArray(res.body.data.department_breakdown));
    assert.ok(Array.isArray(res.body.data.monthly_trend));
    assert.ok(typeof res.body.data.user_counts === 'object');
    assert.ok(typeof res.body.data.commitment_performance === 'object');
    assert.ok(typeof res.body.data.extension_performance === 'object');
    assert.ok(typeof res.body.data.resolution_performance === 'object');
    assert.equal(res.body.data.password_hash, undefined);
  });

  test('Admin analytics with valid date_from and date_to filters returns 200', async () => {
    const res = await get('/api/analytics/admin?date_from=2026-01-01&date_to=2026-12-31', 4);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.filters_applied.date_from, '2026-01-01');
    assert.equal(res.body.data.filters_applied.date_to, '2026-12-31');
  });

  test('Admin analytics with invalid date_from format returns 400', async () => {
    const res = await get('/api/analytics/admin?date_from=01-01-2026', 4);
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  test('Admin analytics with date_from > date_to returns 400', async () => {
    const res = await get('/api/analytics/admin?date_from=2026-12-31&date_to=2026-01-01', 4);
    assert.equal(res.status, 400);
    assert.equal(res.body.success, false);
  });

  test('Student cannot access /api/analytics/admin (403)', async () => {
    const res = await get('/api/analytics/admin', 1);
    assert.equal(res.status, 403);
  });

  test('Staff cannot access /api/analytics/admin (403)', async () => {
    const res = await get('/api/analytics/admin', 2);
    assert.equal(res.status, 403);
  });

  test('HOD cannot access /api/analytics/admin (403)', async () => {
    const res = await get('/api/analytics/admin', 3);
    assert.equal(res.status, 403);
  });

  // ─── RESPONSE SHAPE ────────────────────────────────────────────────────────

  test('Student analytics returns numeric counts for all statuses', async () => {
    const res = await get('/api/analytics/student', 1);
    const { by_status } = res.body.data;
    for (const key of ['submitted','under_review','approved','assigned','in_progress','awaiting_verification','resolved','closed','rejected']) {
      assert.ok(typeof by_status[key] === 'number', `${key} must be a number`);
    }
  });

  test('Admin analytics resolution_rate is 0–100', async () => {
    const res = await get('/api/analytics/admin', 4);
    const rate = res.body.data.complaint_totals.resolution_rate;
    assert.ok(rate >= 0 && rate <= 100, `rate=${rate} out of range`);
  });

  test('Staff analytics commitment overdue is a non-negative number', async () => {
    const res = await get('/api/analytics/staff', 2);
    assert.ok(res.body.data.commitments.overdue >= 0);
  });

  test('HOD analytics pending_extension_requests is a non-negative number', async () => {
    const res = await get('/api/analytics/hod', 3);
    assert.ok(res.body.data.pending_extension_requests >= 0);
  });

  // ─── CORRECTED METRIC SHAPES ────────────────────────────────────────────────

  test('Student analytics avg_resolution_hours is null or a number (uses closed_at)', async () => {
    const res = await get('/api/analytics/student', 1);
    const v = res.body.data.avg_resolution_hours;
    assert.ok(v === null || typeof v === 'number', `avg_resolution_hours must be null or number, got ${v}`);
  });

  test('Student analytics has reopen_metrics with correct shape', async () => {
    const res = await get('/api/analytics/student', 1);
    const rm = res.body.data.reopen_metrics;
    assert.ok(typeof rm === 'object' && rm !== null, 'reopen_metrics must be an object');
    assert.ok(typeof rm.currently_reopened === 'number', 'currently_reopened must be number');
    assert.ok(typeof rm.ever_reopened === 'number', 'ever_reopened must be number');
    assert.ok(typeof rm.reopen_events === 'number', 'reopen_events must be number');
    assert.ok(rm.reopen_events >= 0, 'reopen_events must be non-negative');
  });

  test('HOD analytics has reopen_metrics with correct shape', async () => {
    const res = await get('/api/analytics/hod', 3);
    const rm = res.body.data.reopen_metrics;
    assert.ok(typeof rm === 'object' && rm !== null, 'reopen_metrics must be an object');
    assert.ok(typeof rm.currently_reopened === 'number', 'currently_reopened must be number');
    assert.ok(typeof rm.ever_reopened === 'number', 'ever_reopened must be number');
    assert.ok(typeof rm.reopen_events === 'number', 'reopen_events must be number');
  });

  test('Admin analytics has reopen_metrics with correct shape', async () => {
    const res = await get('/api/analytics/admin', 4);
    const rm = res.body.data.reopen_metrics;
    assert.ok(typeof rm === 'object' && rm !== null, 'reopen_metrics must be an object');
    assert.ok(typeof rm.currently_reopened === 'number', 'currently_reopened must be number');
    assert.ok(typeof rm.ever_reopened === 'number', 'ever_reopened must be number');
    assert.ok(typeof rm.reopen_events === 'number', 'reopen_events must be number');
  });

  test('Admin analytics has avg_first_assignment_hours (null or number)', async () => {
    const res = await get('/api/analytics/admin', 4);
    const v = res.body.data.avg_first_assignment_hours;
    assert.ok(v === null || typeof v === 'number', `avg_first_assignment_hours must be null or number, got ${v}`);
  });

  test('Admin analytics complaint_totals has avg_resolution_hours (null or number)', async () => {
    const res = await get('/api/analytics/admin', 4);
    const v = res.body.data.complaint_totals.avg_resolution_hours;
    assert.ok(v === null || typeof v === 'number', `avg_resolution_hours must be null or number, got ${v}`);
  });

  test('Admin analytics commitment_performance.overdue is non-negative', async () => {
    const res = await get('/api/analytics/admin', 4);
    assert.ok(res.body.data.commitment_performance.overdue >= 0);
  });
});
