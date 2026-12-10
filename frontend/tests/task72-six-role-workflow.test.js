import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getDashboardRouteForRole,
  isRoleAllowed,
  normalizeRole,
} from '../src/utils/auth-roles.js';
import {
  facultyAdminVerifyComplaint,
  respondToClarification,
  hodRoutingDecision,
  resubmitToManagement,
  listManagementRequests,
  decideManagementRequest,
  addLifecycleProgressNote,
  confirmTwoPartyResolution,
  getComplaintTimeline,
  getPendingUserApprovals,
  approvePrivilegedUser,
  rejectPrivilegedUser,
} from '../src/utils/lifecycle-api.js';
import { setTokenProvider } from '../src/utils/api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const readSrc = (rel) => fs.readFileSync(path.resolve(__dirname, '../src', rel), 'utf8');

test('Task 72 Scenario 1 — Six-role routing isolates Faculty Admin, Management, and System Admin dashboards', () => {
  assert.equal(getDashboardRouteForRole('Student'), '/student-dashboard');
  assert.equal(getDashboardRouteForRole('Staff'), '/faculty-dashboard');
  assert.equal(getDashboardRouteForRole('Faculty'), '/faculty-dashboard');
  assert.equal(getDashboardRouteForRole('Faculty Admin'), '/faculty-admin-dashboard');
  assert.equal(getDashboardRouteForRole('Department Head'), '/hod-dashboard');
  assert.equal(getDashboardRouteForRole('HOD'), '/hod-dashboard');
  assert.equal(getDashboardRouteForRole('Management'), '/management-dashboard');
  assert.equal(getDashboardRouteForRole('Administrator'), '/admin-dashboard');
  assert.equal(getDashboardRouteForRole('System Admin'), '/admin-dashboard');

  assert.equal(isRoleAllowed('Administrator', ['Management']), false);
  assert.equal(isRoleAllowed('System Admin', ['Faculty Admin']), false);
  assert.equal(isRoleAllowed('Management', ['Management']), true);
  assert.equal(isRoleAllowed('Faculty Admin', ['Faculty Admin']), true);
  assert.equal(normalizeRole('Staff'), 'Staff');
});

test('Task 72 Scenario 2 — HOD local Route A sends handle_locally without calling Management endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'hod-token');

  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ status: 'success', data: { route: 'handle_locally' } }),
    };
  };

  try {
    await hodRoutingDecision(42, { route: 'handle_locally', remarks: 'Handled in CSE lab' });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/lifecycle/complaints/42/hod-decision'));
    assert.equal(calls[0].body.route, 'handle_locally');
    assert.equal(calls.some((c) => c.url.includes('/management/')), false);
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(() => null);
  }
});

test('Task 72 Scenario 3 — HOD Route B to Management, Management approve/reject/clarify, and HOD resubmit', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'role-token');

  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ status: 'success', data: { requests: [{ id: 9, complaint_id: 42 }] } }),
    };
  };

  try {
    await hodRoutingDecision(42, {
      route: 'request_management',
      remarks: 'Requires central procurement budget',
      support_details: '2 replacement projectors',
    });
    const list = await listManagementRequests();
    assert.equal(Array.isArray(list), true);
    await decideManagementRequest(9, { decision: 'clarification_requested', decision_notes: 'Attach vendor quote' });
    await resubmitToManagement(42, { response: 'Vendor quote attached' });
    await decideManagementRequest(9, {
      decision: 'approved',
      sanctioned_amount: 'INR 50,000',
      sanctioned_resources: '2 projectors',
      release_details: 'Store voucher #402',
    });

    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/42/hod-decision') && c.body.route === 'request_management'));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/management/requests')));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/management/requests/9/decide') && c.body.decision === 'clarification_requested'));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/42/management-resubmit')));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/management/requests/9/decide') && c.body.decision === 'approved'));
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(() => null);
  }
});

test('Task 72 Scenario 4 — Faculty Admin verification, Faculty progress note, two-party closure & timeline APIs', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'staff-token');

  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ status: 'success', data: { events: [] } }),
    };
  };

  try {
    await facultyAdminVerifyComplaint(10, { decision: 'genuine', remarks: 'Valid CSE complaint', department_id: 54 });
    await facultyAdminVerifyComplaint(10, { decision: 'clarification_requested', remarks: 'Please clarify room number.' });
    await facultyAdminVerifyComplaint(10, { decision: 'not_genuine', remarks: 'Duplicate spam report.' });
    await respondToClarification(10, { response: 'Room C-204' });
    await addLifecycleProgressNote(10, { note_text: 'Ordered replacement lamp' });
    await confirmTwoPartyResolution(77, { decision: 'disputed', remarks: 'Projector still flickers after 10 minutes' });
    await getComplaintTimeline(10);

    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/faculty-admin-verify') && c.body.decision === 'genuine' && c.body.department_id === 54));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/faculty-admin-verify') && c.body.decision === 'clarification_requested'));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/faculty-admin-verify') && c.body.decision === 'not_genuine'));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/clarification-response')));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/progress-notes')));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/resolutions/77/confirm-two-party') && c.body.decision === 'disputed'));
    assert.ok(calls.some((c) => c.url.endsWith('/lifecycle/complaints/10/timeline')));
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(() => null);
  }
});

test('Task 72 Scenario 5 — System Admin pending privileged user approvals APIs', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'admin-token');

  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body ? JSON.parse(opts.body) : null });
    return {
      ok: true,
      status: 200,
      headers: new Map([['content-type', 'application/json']]),
      json: async () => ({ status: 'success', data: { users: [{ id: 55, role: 'Management', approval_status: 'pending' }] } }),
    };
  };

  try {
    const pending = await getPendingUserApprovals();
    assert.equal(pending.length, 1);
    await approvePrivilegedUser(55, 'Verified');
    await rejectPrivilegedUser(56, 'Unknown requester');

    assert.ok(calls.some((c) => c.url.endsWith('/users/pending-approvals')));
    assert.ok(calls.some((c) => c.url.endsWith('/users/55/approve')));
    assert.ok(calls.some((c) => c.url.endsWith('/users/56/reject')));
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(() => null);
  }
});

test('Task 72 Scenario 6 — Dashboards and pages use real APIs with zero hardcoded demo complaints or fake stats', () => {
  const mgmtSrc = readSrc('pages/ManagementDashboard.jsx');
  assert.equal(mgmtSrc.includes('DEMO_COMPLAINTS'), false);
  assert.ok(mgmtSrc.includes('listManagementRequests'));
  assert.ok(mgmtSrc.includes('decideManagementRequest'));
  assert.ok(mgmtSrc.includes('/analytics/management'));

  const homeSrc = readSrc('pages/Home.jsx');
  assert.ok(homeSrc.includes('/analytics/public-stats'));
  assert.equal(homeSrc.includes('+12 this week'), false);

  const registerSrc = readSrc('pages/Register.jsx');
  assert.ok(registerSrc.includes('/auth/register-faculty'));
  assert.ok(registerSrc.includes('/auth/register-privileged'));

  const userMgmtSrc = readSrc('pages/UserManagement.jsx');
  assert.ok(userMgmtSrc.includes('getPendingUserApprovals'));
  assert.ok(userMgmtSrc.includes('approvePrivilegedUser'));
  assert.ok(userMgmtSrc.includes('rejectPrivilegedUser'));

  const facultyAdminSrc = readSrc('pages/FacultyAdminDashboard.jsx');
  assert.ok(facultyAdminSrc.includes('facultyAdminVerifyComplaint'));
  assert.ok(facultyAdminSrc.includes('/analytics/faculty-admin'));

  const issueDetailsSrc = readSrc('components/issues/IssueDetails.jsx');
  assert.ok(issueDetailsSrc.includes('hodRoutingDecision'));
  assert.ok(issueDetailsSrc.includes('resubmitToManagement'));
  assert.ok(issueDetailsSrc.includes('respondToClarification'));
  assert.ok(issueDetailsSrc.includes('getComplaintTimeline'));
});

test('System Admin role separation — AdminDashboard removes ComplaintVerification while retaining read-only AllComplaints and preserving FacultyAdminDashboard', () => {
  const adminSrc = readSrc('pages/AdminDashboard.jsx');
  assert.equal(adminSrc.includes('ComplaintVerification'), false);
  assert.equal(adminSrc.includes("name: 'Complaint Verification'"), false);
  assert.equal(adminSrc.includes("targetMenu: 'Complaint Verification'"), false);
  assert.equal(adminSrc.includes('<option>Complaint Verification</option>'), false);
  assert.equal(adminSrc.includes("activeMenu === 'Complaint Verification'"), false);
  assert.ok(adminSrc.includes('<AllComplaints'));

  const facultyAdminSrc = readSrc('pages/FacultyAdminDashboard.jsx');
  assert.ok(facultyAdminSrc.includes('facultyAdminVerifyComplaint'));

  const appSrc = readSrc('App.jsx');
  assert.ok(appSrc.includes('path="/faculty-admin-dashboard"'));
  assert.ok(appSrc.includes("allowedRoles={['Faculty Admin']}"));
  assert.equal(appSrc.includes('ComplaintVerification'), false);
});
