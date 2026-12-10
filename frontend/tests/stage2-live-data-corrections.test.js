import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readSrc = (rel) => fs.readFileSync(path.resolve(__dirname, '../src', rel), 'utf8');

test('Stage 2 — Home.jsx maps snake_case /analytics/public-stats fields with zero, loading, and error states', () => {
  const src = readSrc('pages/Home.jsx');
  assert.ok(src.includes('/analytics/public-stats'));
  assert.ok(src.includes('data.total_complaints'));
  assert.ok(src.includes('data.resolved_complaints'));
  assert.ok(src.includes('data.active_complaints'));
  assert.ok(src.includes('data.active_departments'));
  assert.ok(src.includes('total > 0 ? Math.round((resolved / total) * 100) : 0'));
  assert.ok(src.includes('statsLoading'));
  assert.ok(src.includes('statsError'));
  assert.equal(src.includes('data.totalComplaints'), false);
});

test('Stage 2 — complaintContext.js removes unused initialComplaints dummy fixture', () => {
  const src = readSrc('context/complaintContext.js');
  assert.equal(src.includes('initialComplaints'), false);
  assert.equal(src.includes('Rahul Sharma'), false);
  assert.equal(src.includes('Priya Kumar'), false);
  assert.equal(src.includes('Arjun Rao'), false);
});

test('Stage 2 — AdminNotifications.jsx removes misleading sample-data banner while preserving empty state', () => {
  const src = readSrc('pages/AdminNotifications.jsx');
  assert.equal(src.includes('sample frontend notifications'), false);
  assert.ok(src.includes('Clear filters'));
});

test('Stage 2 — AdminDashboard.jsx uses /health/system, six-role by_role analytics, and Audit Logs pagination', () => {
  const src = readSrc('pages/AdminDashboard.jsx');
  assert.ok(src.includes("api.get('/health/system')"));
  assert.equal(src.includes("storage: analyticsRes.status === 'fulfilled'"), false);
  assert.equal(src.includes('/users?page=1&limit=100'), false);
  assert.ok(src.includes('user_counts?.by_role'));
  assert.ok(src.includes('pagination.hasPrevPage'));
  assert.ok(src.includes('pagination.hasNextPage'));
  assert.ok(src.includes('Previous'));
  assert.ok(src.includes('Next'));
});

test('Stage 2 — UserManagement.jsx uses approval_status API filtering for Approved & Rejected tabs with pagination', () => {
  const src = readSrc('pages/UserManagement.jsx');
  assert.ok(src.includes("privileged_only: 'true'"));
  assert.ok(src.includes("approval_status: approvalViewTab === 'Approved Accounts' ? 'approved' : 'rejected'"));
  assert.ok(src.includes('u.approval_status'));
  assert.ok(src.includes('u.approval_remarks'));
  assert.equal(src.includes('rejected / inactive'), false);
  assert.ok(src.includes('approvalHistoryPagination.hasPrevPage'));
  assert.ok(src.includes('approvalHistoryPagination.hasNextPage'));
});
