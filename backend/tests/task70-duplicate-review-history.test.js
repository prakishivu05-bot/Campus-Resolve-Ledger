import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DuplicateDetectionService } from '../src/services/duplicate-detection.service.js';

function makeHistoryMockDb({ withAudit = true } = {}) {
  const complaints = [
    { id: 101, complaint_code: 'CLR-0101', student_id: 6, department_id: 10, title: 'Lab 3 projector', description: 'Flickering', status: 'in_progress', current_assigned_to: 4 },
    { id: 102, complaint_code: 'CLR-0102', student_id: 7, department_id: 10, title: 'Lab 3 projector', description: 'Shuts off', status: 'submitted', current_assigned_to: 4 }
  ];
  const reviews = [
    {
      id: 11,
      complaint_id: 101,
      potential_duplicate_id: 102,
      similarity_score: 82.5,
      review_status: 'not_duplicate',
      reviewed_by: 1,
      reviewer_name: 'Admin User',
      review_notes: 'Confirmed different room wing',
      created_at: '2026-12-02T10:00:00Z',
      reviewed_at: '2026-12-02T10:15:00Z'
    }
  ];
  const audits = withAudit
    ? [
        {
          id: 502,
          actor_user_id: 1,
          actor_name: 'Admin User',
          entity_id: 11,
          action: 'duplicate_review_recorded',
          old_values: JSON.stringify({ review_status: 'confirmed_duplicate' }),
          new_values: JSON.stringify({ complaint_id: 101, potential_duplicate_id: 102, review_status: 'not_duplicate' }),
          created_at: '2026-12-02T10:15:00Z'
        },
        {
          id: 501,
          actor_user_id: 2,
          actor_name: 'HOD CSE',
          entity_id: 11,
          action: 'duplicate_review_recorded',
          old_values: null,
          new_values: JSON.stringify({ complaint_id: 101, potential_duplicate_id: 102, review_status: 'confirmed_duplicate' }),
          created_at: '2026-12-02T10:00:00Z'
        }
      ]
    : [];

  const queries = [];
  const queryImpl = async (sql, params = []) => {
    queries.push(sql);
    if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
      const found = complaints.find((c) => c.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM complaint_status_history') || sql.includes('FROM complaint_assignments')) return [[]];
    if (sql.includes('FROM attachments')) return [[]];
    if (sql.includes('FROM duplicate_reviews dr')) {
      return [reviews.filter((r) => r.complaint_id === Number(params[0]))];
    }
    if (sql.includes('FROM audit_logs al')) {
      return [audits.filter((a) => params.includes(a.entity_id))];
    }
    return [[]];
  };

  return { queries, dbPool: { query: queryImpl } };
}

describe('Task 70 — Duplicate Review Audit History & Traceability (Mocked, Zero MySQL)', () => {
  test('1. HOD (same dept) & Admin receive current vs superseded audit trail without student PII or lifecycle mutation', async () => {
    const { queries, dbPool } = makeHistoryMockDb({ withAudit: true });

    for (const actor of [
      { id: 2, role: 'Department Head', department_id: 10 },
      { id: 1, role: 'Administrator', department_id: null }
    ]) {
      const hist = await DuplicateDetectionService.getDuplicateReviewHistory(101, actor, dbPool);
      assert.equal(hist.authorizedForHistory, true);
      assert.equal(hist.currentReviews.length, 1);
      assert.equal(hist.currentReviews[0].reviewer_name, 'Admin User');
      assert.equal(hist.auditHistory.length, 2);
      assert.equal(hist.auditHistory[0].lifecycle_state, 'current');
      assert.equal(hist.auditHistory[0].recorded_status, 'not_duplicate');
      assert.equal(hist.auditHistory[0].previous_status, 'confirmed_duplicate');
      assert.equal(hist.auditHistory[1].lifecycle_state, 'superseded');
      assert.equal(hist.auditHistory[1].actor_name, 'HOD CSE');
      assert.ok(hist.limitation.includes('latest decision per pair'));
    }

    assert.equal(queries.some((q) => /^\s*(INSERT|UPDATE|DELETE)/i.test(q)), false);
  });

  test('2. Student & Staff do not receive reviewer identities, notes, or audit history; wrong-dept HOD gets 404', async () => {
    const { dbPool } = makeHistoryMockDb({ withAudit: true });

    const stud = await DuplicateDetectionService.getDuplicateReviewHistory(101, { id: 6, role: 'Student', department_id: 10 }, dbPool);
    assert.equal(stud.authorizedForHistory, false);
    assert.equal(stud.currentReviews.length, 0);
    assert.equal(stud.auditHistory.length, 0);

    const staff = await DuplicateDetectionService.getDuplicateReviewHistory(101, { id: 4, role: 'Staff', department_id: 10 }, dbPool);
    assert.equal(staff.authorizedForHistory, false);
    assert.equal(staff.currentReviews.length, 0);

    await assert.rejects(
      () => DuplicateDetectionService.getDuplicateReviewHistory(101, { id: 3, role: 'Department Head', department_id: 20 }, dbPool),
      (err) => err.status === 404
    );
  });

  test('3. Missing audit records return empty auditHistory without fabricating history', async () => {
    const { dbPool } = makeHistoryMockDb({ withAudit: false });
    const hist = await DuplicateDetectionService.getDuplicateReviewHistory(101, { id: 1, role: 'Administrator' }, dbPool);
    assert.equal(hist.authorizedForHistory, true);
    assert.equal(hist.currentReviews.length, 1);
    assert.equal(hist.auditHistory.length, 0);
  });
});
