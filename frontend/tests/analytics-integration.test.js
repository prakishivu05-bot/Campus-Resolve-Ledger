import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.resolve(__dirname, '../src/pages');

describe('Task 19.2 — Frontend Analytics API & Dashboard Integration Tests', () => {
  const originalFetch = globalThis.fetch;
  let mockFetchCalls = [];

  function mockFetch(handler) {
    globalThis.fetch = async (url, options = {}) => {
      mockFetchCalls.push({ url, options });
      return handler(url, options);
    };
  }

  beforeEach(() => {
    mockFetchCalls = [];
    setTokenProvider(() => 'analytics-test-jwt');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  test('calls GET /api/analytics/student with Bearer token', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      success: true,
      data: {
        total: 4,
        by_status: { submitted: 1, under_review: 1, in_progress: 1, resolved: 1 },
        resolved_or_closed: 1,
        by_severity: { high: 1, medium: 2, low: 1 },
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const res = await api.get('/analytics/student');
    assert.equal(mockFetchCalls.length, 1);
    assert.ok(mockFetchCalls[0].url.endsWith('/api/analytics/student'));
    assert.equal(mockFetchCalls[0].options.headers.get('Authorization'), 'Bearer analytics-test-jwt');
    assert.equal(res.data.total, 4);
    assert.equal(res.data.resolved_or_closed, 1);
  });

  test('calls GET /api/analytics/staff and parses assigned_complaints & commitments', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      success: true,
      data: {
        assigned_complaints: { currently_assigned: 3, in_progress: 2, resolved_or_closed: 1 },
        commitments: { total: 4, active: 2, fulfilled: 1, overdue: 1 },
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const res = await api.get('/analytics/staff');
    assert.ok(mockFetchCalls[0].url.endsWith('/api/analytics/staff'));
    assert.equal(res.data.assigned_complaints.currently_assigned, 3);
    assert.equal(res.data.commitments.overdue, 1);
  });

  test('calls GET /api/analytics/hod and parses department-scoped stats', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      success: true,
      data: {
        department_id: 2,
        total: 12,
        by_status: { submitted: 2, under_review: 1, approved: 3, rejected: 1, awaiting_verification: 2 },
        resolved_or_closed: 3,
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const res = await api.get('/analytics/hod');
    assert.ok(mockFetchCalls[0].url.endsWith('/api/analytics/hod'));
    assert.equal(res.data.total, 12);
    assert.equal(res.data.by_status.approved, 3);
  });

  test('calls GET /api/analytics/admin with optional date_from and date_to', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      success: true,
      data: {
        complaint_totals: { total: 20, resolved_or_closed: 10, resolution_rate: 50 },
        department_breakdown: [{ department_id: 1, department_name: 'CSE', total: 10, resolved_or_closed: 5, pending: 2 }],
        monthly_trend: [{ month: '2026-11', count: 5, resolved: 2 }],
        user_counts: { total_users: 40 },
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    const res = await api.get('/analytics/admin?date_from=2026-08-01&date_to=2026-11-27');
    assert.ok(mockFetchCalls[0].url.includes('/api/analytics/admin?date_from=2026-08-01&date_to=2026-11-27'));
    assert.equal(res.data.complaint_totals.resolution_rate, 50);
    assert.equal(res.data.user_counts.total_users, 40);
  });

  test('throws ApiError 403 when role is unauthorized', async () => {
    mockFetch(async () => new Response(JSON.stringify({
      success: false,
      message: 'Access denied. Administrator role required.'
    }), { status: 403, headers: { 'Content-Type': 'application/json' } }));

    await assert.rejects(
      () => api.get('/analytics/admin'),
      (err) => err instanceof ApiError && err.status === 403
    );
  });

  test('dashboard pages fetch live analytics APIs and contain no hardcoded mock summary counts', () => {
    const adminSrc = fs.readFileSync(path.join(pagesDir, 'AdminDashboard.jsx'), 'utf8');
    const hodSrc = fs.readFileSync(path.join(pagesDir, 'HODDashboard.jsx'), 'utf8');
    const facultySrc = fs.readFileSync(path.join(pagesDir, 'FacultyDashboard.jsx'), 'utf8');
    const studentSrc = fs.readFileSync(path.join(pagesDir, 'StudentDashboard.jsx'), 'utf8');
    const reportsSrc = fs.readFileSync(path.join(pagesDir, 'ReportsAnalytics.jsx'), 'utf8');

    assert.ok(adminSrc.includes("api.get('/analytics/admin')"));
    assert.ok(!adminSrc.includes("value: '156'"));
    assert.ok(!adminSrc.includes("value: '428'"));

    assert.ok(hodSrc.includes("api.get('/analytics/hod')"));
    assert.ok(!hodSrc.includes("value: '48'"));

    assert.ok(facultySrc.includes("api.get('/analytics/staff')"));
    assert.ok(studentSrc.includes("api.get('/analytics/student')"));

    assert.ok(reportsSrc.includes('/analytics/admin'));
    assert.ok(!reportsSrc.includes('const reportData = ['));
    assert.ok(reportsSrc.includes('Retry'), 'ReportsAnalytics must render Retry on error');
    assert.ok(!facultySrc.includes('.catch(() => {})'), 'FacultyDashboard must not silently swallow analytics errors');
    assert.ok(!studentSrc.includes('.catch(() => {})'), 'StudentDashboard must not silently swallow analytics errors');
    assert.ok(adminSrc.includes('user?.id'), 'AdminDashboard must reset/refetch analytics on user switch');
    assert.ok(hodSrc.includes('user?.id'), 'HODDashboard must reset/refetch analytics on user switch');
  });
});
