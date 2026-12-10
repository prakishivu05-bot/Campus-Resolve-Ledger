import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTokenProvider, ApiError } from '../src/utils/api.js';
import {
  detectRelatedDraft,
  getRelatedComplaints,
  recordDuplicateReview,
  getDuplicateReviewHistory,
  formatDuplicateNotice
} from '../src/utils/duplicate-api.js';
import { normalizeNotification } from '../src/utils/notification-normalizer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Task 66 — detectRelatedDraft handles candidates_found, no_candidates, insufficient_information, and unavailable errors', async () => {
  const originalFetch = globalThis.fetch;
  setTokenProvider(() => 'mock-jwt');

  try {
    // 1. Candidates found (privacy-safe)
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        success: true,
        data: {
          outcome: 'candidates_found',
          canStillSubmit: true,
          notice: 'A potentially related issue may already be under review. You can still submit your complaint.',
          candidates: [{ match_type: 'likely_duplicate', confidence: 'high', similarity_score: 78.5, matching_signals: ['Shared category'] }]
        }
      })
    });
    const found = await detectRelatedDraft({ title: 'Projector flickering', description: 'Lab 3 ceiling projector shuts off.', category_id: 1 });
    assert.equal(found.outcome, 'candidates_found');
    assert.equal(found.canStillSubmit, true);
    assert.ok(formatDuplicateNotice(found).includes('You can still submit your complaint.'));

    // 2. No candidates
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { outcome: 'no_candidates', canStillSubmit: true, candidates: [] } })
    });
    const none = await detectRelatedDraft({ title: 'Unique issue', description: 'Very specific unique description.' });
    assert.equal(formatDuplicateNotice(none), null);

    // 3. Insufficient information
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: true, data: { outcome: 'insufficient_information', abstained: true, canStillSubmit: true, candidates: [] } })
    });
    const insuff = await detectRelatedDraft({ title: 'Help', description: 'Fix' });
    assert.equal(insuff.abstained, true);

    // 4. Detection unavailable (503) throws ApiError cleanly without blocking form
    globalThis.fetch = async () => ({
      ok: false,
      status: 503,
      headers: { get: () => 'application/json' },
      json: async () => ({ success: false, message: 'Service unavailable' })
    });
    await assert.rejects(() => detectRelatedDraft({ title: 'Test', description: 'Testing 503' }), (e) => e instanceof ApiError && e.status === 503);
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }
});

test('Task 66 — Staff/HOD/Admin related retrieval & human duplicate review endpoints, plus IssueForm non-blocking integration', async () => {
  const originalFetch = globalThis.fetch;
  setTokenProvider(() => 'mock-jwt');

  try {
    globalThis.fetch = async (url, opts) => {
      if (url.endsWith('/complaints/101/related')) {
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({
            success: true,
            data: { outcome: 'candidates_found', candidates: [{ complaint_id: 102, complaint_code: 'CLR-0102' }], reviews: [] }
          })
        };
      }
      if (url.endsWith('/complaints/101/duplicate-reviews')) {
        const body = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          headers: { get: () => 'application/json' },
          json: async () => ({ success: true, data: { review: { id: 1, review_status: body.decision } } })
        };
      }
      return { ok: false, status: 404, headers: { get: () => 'application/json' }, json: async () => ({}) };
    };

    const rel = await getRelatedComplaints(101);
    assert.equal(rel.candidates[0].complaint_code, 'CLR-0102');

    const rev = await recordDuplicateReview(101, {
      potential_duplicate_id: 102,
      decision: 'confirmed_duplicate',
      review_notes: 'Confirmed by HOD'
    });
    assert.equal(rev.review_status, 'confirmed_duplicate');
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }

  const issueFormSrc = fs.readFileSync(path.resolve(__dirname, '../src/components/issues/IssueForm.jsx'), 'utf8');
  assert.ok(issueFormSrc.includes('detectRelatedDraft'));
  assert.ok(issueFormSrc.includes('formatDuplicateNotice'));
  assert.ok(issueFormSrc.includes('if (isSubmitting) return;'));
});

test('Task 67 — IssueDetails wires HOD/Admin duplicate review with strict semantics and duplicate-submit protection', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../src/components/issues/IssueDetails.jsx'), 'utf8');
  assert.ok(src.includes('getRelatedComplaints'));
  assert.ok(src.includes('recordDuplicateReview'));
  assert.ok(src.includes('if (!isHod && !isAdmin) return null;'));
  assert.ok(src.includes('if (submittingDuplicateReview || (!isHod && !isAdmin)) return;'));
  assert.ok(src.includes('Unreviewed Candidate'));
  assert.ok(src.includes('Confirmed Duplicate'));
  assert.ok(src.includes('Not Duplicate'));
  assert.ok(src.includes('does not mean &quot;Related Only&quot;'));
  assert.ok(src.includes('duplicate review never alters complaint status'));
});

test('Task 69 — normalizeNotification maps duplicate_review_confirmed and duplicate_review_cleared into Complaints', () => {
  const confirmed = normalizeNotification({
    id: 1,
    complaint_id: 101,
    notification_type: 'duplicate_review_confirmed',
    title: 'Complaint Duplicate Review Update',
    message: 'Your complaint (CLR-0101) was marked as a confirmed duplicate.',
    is_read: 0,
    created_at: new Date().toISOString()
  });
  assert.equal(confirmed.category, 'Complaints');
  assert.equal(confirmed.type, 'progress');
  assert.equal(confirmed.read, false);

  const cleared = normalizeNotification({
    id: 2,
    complaint_id: 101,
    notification_type: 'duplicate_review_cleared',
    title: 'Complaint Duplicate Review Update',
    message: 'Your complaint (CLR-0101) was marked as not a duplicate.',
    is_read: 1,
    created_at: new Date().toISOString()
  });
  assert.equal(cleared.category, 'Complaints');
  assert.equal(cleared.read, true);
});

test('Task 70 — getDuplicateReviewHistory fetches review history and IssueDetails renders audit trail & limitation', async () => {
  const originalFetch = globalThis.fetch;
  setTokenProvider(() => 'mock-jwt');
  globalThis.fetch = async (url) => {
    assert.ok(url.endsWith('/complaints/101/duplicate-reviews/history'));
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        success: true,
        data: {
          authorizedForHistory: true,
          currentReviews: [{ id: 11, review_status: 'not_duplicate', reviewer_name: 'Admin User' }],
          auditHistory: [{ audit_id: 502, recorded_status: 'not_duplicate', lifecycle_state: 'current', actor_name: 'Admin User' }]
        }
      })
    };
  };
  try {
    const hist = await getDuplicateReviewHistory(101);
    assert.equal(hist.authorizedForHistory, true);
    assert.equal(hist.auditHistory[0].lifecycle_state, 'current');
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }

  const src = fs.readFileSync(path.resolve(__dirname, '../src/components/issues/IssueDetails.jsx'), 'utf8');
  assert.ok(src.includes('getDuplicateReviewHistory'));
  assert.ok(src.includes('Review Audit Trail:'));
  assert.ok(src.includes('Earlier historical review details are unavailable'));
});
