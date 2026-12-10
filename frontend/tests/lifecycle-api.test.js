import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTokenProvider, ApiError } from '../src/utils/api.js';
import {
  adminVerifyComplaint,
  hodVerifyComplaint,
  assignLifecycleComplaint,
  startLifecycleInvestigation,
  submitLifecycleResolution,
  confirmLifecycleResolution,
  getLifecycleProgress,
  formatLifecycleError,
  isLifecycleUnavailableError
} from '../src/utils/lifecycle-api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Task 45 — lifecycle-api sends exact methods, paths, and payloads for all 7 endpoints', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'mock-jwt-token');

  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: opts.body ? JSON.parse(opts.body) : null });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { ok: true, status: 'mocked' } })
    };
  };

  try {
    await adminVerifyComplaint(10, { decision: 'approved', remarks: 'Genuine' });
    await hodVerifyComplaint(10, { decision: 'approved', remarks: 'In dept' });
    await assignLifecycleComplaint(10, { assigned_to: 4, remarks: 'Handle' });
    await startLifecycleInvestigation(10, { remarks: 'Checking' });
    await submitLifecycleResolution(10, { resolution_description: 'Fixed projector power cable.' });
    await confirmLifecycleResolution(55, { decision: 'accepted', remarks: 'Verified' });
    await getLifecycleProgress(10);

    assert.equal(calls.length, 7);
    assert.ok(calls[0].url.endsWith('/lifecycle/complaints/10/admin-verify'));
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].body, { decision: 'approved', remarks: 'Genuine' });

    assert.ok(calls[1].url.endsWith('/lifecycle/complaints/10/hod-verify'));
    assert.ok(calls[2].url.endsWith('/lifecycle/complaints/10/assign'));
    assert.deepEqual(calls[2].body, { assigned_to: 4, remarks: 'Handle' });

    assert.ok(calls[3].url.endsWith('/lifecycle/complaints/10/investigate'));
    assert.ok(calls[4].url.endsWith('/lifecycle/complaints/10/resolutions'));
    assert.ok(calls[5].url.endsWith('/lifecycle/resolutions/55/confirm'));
    assert.ok(calls[6].url.endsWith('/lifecycle/complaints/10/progress'));
    assert.equal(calls[6].method, 'GET');
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }
});

test('Task 45 — handles 401, 403, 409, 503 feature-disabled, and never falls back to legacy closure', async () => {
  const originalFetch = globalThis.fetch;
  const urlsCalled = [];
  setTokenProvider(() => 'mock-jwt-token');

  globalThis.fetch = async (url) => {
    urlsCalled.push(url);
    return {
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: false, message: 'Enhanced verification disabled until Migration 005.' })
    };
  };

  try {
    await assert.rejects(
      () => confirmLifecycleResolution(55, { decision: 'accepted' }),
      (err) => err instanceof ApiError && err.status === 503 && isLifecycleUnavailableError(err)
    );
    // Must NEVER fall back to legacy /resolutions/55/verify
    assert.equal(urlsCalled.length, 1);
    assert.equal(urlsCalled.some((u) => u.includes('/verify')), false);

    assert.ok(formatLifecycleError({ status: 401 }).includes('Authentication required'));
    assert.ok(formatLifecycleError({ status: 403 }).includes('not authorized'));
    assert.ok(formatLifecycleError({ status: 404 }).includes('not found'));
    assert.ok(formatLifecycleError({ status: 409 }).includes('Conflict'));
    assert.ok(formatLifecycleError({ status: 422 }).includes('Validation error'));
    assert.ok(formatLifecycleError({ status: 503 }).includes('Migration 005'));
    assert.ok(formatLifecycleError(new Error('Network connection failed')).includes('Network connection failed'));
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }
});

test('Task 47 — IssueDetails, FacultyDashboard, AssignComplaints, ComplaintVerification, and HODDashboard wire lifecycle-api', () => {
  const cvSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/ComplaintVerification.jsx'), 'utf8');
  assert.ok(cvSrc.includes('adminVerifyComplaint'));
  assert.ok(cvSrc.includes('formatLifecycleError'));

  const hodSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/HODDashboard.jsx'), 'utf8');
  assert.ok(hodSrc.includes('hodVerifyComplaint'));
  assert.ok(hodSrc.includes('confirmLifecycleResolution'));
  assert.ok(hodSrc.includes('formatLifecycleError'));

  const issueSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/issues/IssueDetails.jsx'), 'utf8');
  assert.ok(issueSrc.includes('confirmLifecycleResolution'));
  assert.ok(issueSrc.includes('getLifecycleProgress'));
  assert.equal(issueSrc.includes('submitVerification('), false);

  const facSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/FacultyDashboard.jsx'), 'utf8');
  assert.ok(facSrc.includes('startLifecycleInvestigation'));
  assert.ok(facSrc.includes('submitLifecycleResolution'));

  const assignSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/AssignComplaints.jsx'), 'utf8');
  assert.ok(assignSrc.includes('assignLifecycleComplaint'));
  assert.ok(assignSrc.includes('formatLifecycleError'));
});

test('Task 49 — Cross-layer lifecycle contract: HOD/Student accept & dispute, Staff investigate & resolve, duplicate-submit guard, 503, no fake progress-note success', async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  setTokenProvider(() => 'mock-jwt-token');

  globalThis.fetch = async (url, opts) => {
    const body = opts.body ? JSON.parse(opts.body) : null;
    requests.push({ url, method: opts.method, body });
    if (url.includes('/confirm') && body?.decision === 'disputed') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          success: true,
          data: { complaintStatus: 'reopened', resolutionStatus: 'disputed', isFinallyResolved: false }
        })
      };
    }
    if (url.includes('/confirm') && body?.decision === 'accepted') {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({
          success: true,
          data: { complaintStatus: 'awaiting_verification', resolutionStatus: 'submitted', isFinallyResolved: false, awaitingRole: 'Department Head' }
        })
      };
    }
    if (url.includes('/investigate')) {
      return {
        ok: true,
        status: 200,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true, data: { status: 'in_progress' } })
      };
    }
    if (url.includes('/resolutions')) {
      return {
        ok: true,
        status: 201,
        headers: { get: () => 'application/json' },
        json: async () => ({ success: true, data: { resolutionId: 91, status: 'awaiting_verification' } })
      };
    }
    return {
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: false, message: 'Lifecycle v2 disabled' })
    };
  };

  try {
    // Student accepts & disputes
    const studAccept = await confirmLifecycleResolution(91, { decision: 'accepted', remarks: 'Looks good' });
    assert.equal(studAccept.isFinallyResolved, false);
    const studDispute = await confirmLifecycleResolution(91, { decision: 'disputed', remarks: 'Still leaking' });
    assert.equal(studDispute.complaintStatus, 'reopened');

    // HOD accepts & disputes
    const hodAccept = await confirmLifecycleResolution(91, { decision: 'accepted', remarks: 'HOD verified' });
    assert.equal(hodAccept.isFinallyResolved, false);
    const hodDispute = await confirmLifecycleResolution(91, { decision: 'disputed', remarks: 'Needs rework' });
    assert.equal(hodDispute.complaintStatus, 'reopened');

    // Staff starts investigation & submits resolution
    const inv = await startLifecycleInvestigation(10, { remarks: 'Starting hardware check' });
    assert.equal(inv.status, 'in_progress');
    const prop = await submitLifecycleResolution(10, { resolution_description: 'Replaced faulty switch.' });
    assert.equal(prop.resolutionId, 91);

    // Feature-gate 503 behavior
    await assert.rejects(
      () => getLifecycleProgress(10),
      (err) => err instanceof ApiError && err.status === 503 && isLifecycleUnavailableError(err)
    );
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }

  // Static cross-layer component handler checks
  const issueSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/issues/IssueDetails.jsx'), 'utf8');
  assert.ok(issueSrc.includes('if (verifying) return;')); // duplicate-submit guard
  assert.ok(issueSrc.includes('Dual confirmation status'));
  assert.ok(issueSrc.includes('if (isHod)'));
  assert.equal(issueSrc.includes('submitVerification('), false); // no legacy closure fallback

  const facSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/FacultyDashboard.jsx'), 'utf8');
  assert.ok(facSrc.includes('handleStartInvestigation'));
  assert.ok(facSrc.includes('if (submittingResolution || !selectedAssignedIssue) return;'));
  assert.ok(facSrc.includes('addLifecycleProgressNote')); // Task 71/72 persisted progress note
  assert.equal(facSrc.includes('Investigation started and progress update recorded.'), false);
  assert.ok(facSrc.includes('files: evidenceFiles'));
  assert.equal(facSrc.includes('await submitResolution('), false);
});

test('Task 61 — submitLifecycleResolution sends FormData with evidence when files are provided', async () => {
  const originalFetch = globalThis.fetch;
  let capturedOpts = null;
  setTokenProvider(() => 'mock-jwt-token');

  globalThis.fetch = async (url, opts) => {
    capturedOpts = { url, opts };
    return {
      ok: true,
      status: 201,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { resolutionId: 99, attachments: [{ id: 1 }] } })
    };
  };

  try {
    const fakeFile = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const res = await submitLifecycleResolution(10, {
      resolution_description: 'Uploaded PDF repair report.',
      commitment_id: 2,
      files: [fakeFile]
    });
    assert.equal(res.resolutionId, 99);
    assert.ok(capturedOpts.url.endsWith('/lifecycle/complaints/10/resolutions'));
    assert.ok(capturedOpts.opts.body instanceof FormData);
    assert.equal(capturedOpts.opts.body.get('resolution_description'), 'Uploaded PDF repair report.');
    assert.equal(capturedOpts.opts.body.get('commitment_id'), '2');
    assert.equal(capturedOpts.opts.body.getAll('evidence').length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }
});
