import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DuplicateDetectionService } from '../src/services/duplicate-detection.service.js';

function makeNotifMockDb({ failNotificationInsert = false, sameOwner = false } = {}) {
  const complaints = [
    {
      id: 101,
      complaint_code: 'CLR-0101',
      student_id: 6,
      student_name: 'Alice Secret',
      department_id: 10,
      title: 'Private Title One',
      description: 'Projector flickering in Lab 3 during class.',
      status: 'in_progress'
    },
    {
      id: 102,
      complaint_code: 'CLR-0102',
      student_id: sameOwner ? 6 : 7,
      student_name: 'Bob Secret',
      department_id: 10,
      title: 'Private Title Two',
      description: 'Lab 3 ceiling projector lamp shutting off.',
      status: 'submitted'
    }
  ];
  const reviews = [];
  const notifications = [];
  const audits = [];
  let reviewPendingTx = false;
  let reviewCommitted = false;

  const queryImpl = async (sql, params = []) => {
    if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
      const found = complaints.find((c) => c.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM complaint_status_history') || sql.includes('FROM complaint_assignments')) return [[]];
    if (sql.includes('FROM attachments')) return [[]];
    if (sql.includes('SELECT id, review_status FROM duplicate_reviews')) {
      const found = reviews.find(
        (r) =>
          (r.complaint_id === Number(params[0]) && r.potential_duplicate_id === Number(params[1])) ||
          (r.complaint_id === Number(params[2]) && r.potential_duplicate_id === Number(params[3]))
      );
      return [found ? [{ id: found.id, review_status: found.review_status }] : []];
    }
    if (sql.includes('INSERT INTO duplicate_reviews')) {
      reviewPendingTx = true;
      const id = reviews.length + 1;
      reviews.push({
        id,
        complaint_id: Number(params[0]),
        potential_duplicate_id: Number(params[1]),
        review_status: params[3],
        reviewed_by: params[4]
      });
      return [{ insertId: id }];
    }
    if (sql.includes('UPDATE duplicate_reviews')) {
      reviewPendingTx = true;
      const found = reviews.find((r) => r.id === Number(params[3]));
      if (found) found.review_status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      audits.push(params);
      return [{ insertId: audits.length }];
    }
    if (sql.includes('INSERT INTO notifications')) {
      if (failNotificationInsert) {
        throw new Error('Simulated notification table failure');
      }
      assert.equal(reviewCommitted, true); // Never notify before review commit succeeds
      notifications.push({
        id: notifications.length + 1,
        recipient_user_id: params[0],
        complaint_id: params[1],
        notification_type: params[3],
        title: params[4],
        message: params[5]
      });
      return [{ insertId: notifications.length }];
    }
    return [[]];
  };

  return {
    complaints,
    reviews,
    notifications,
    dbPool: {
      query: queryImpl,
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {
          if (reviewPendingTx) {
            reviewCommitted = true;
            reviewPendingTx = false;
          }
        },
        rollback: async () => {
          reviewPendingTx = false;
        },
        release: () => {},
        query: queryImpl
      })
    }
  };
}

describe('Task 69 — Privacy-Safe Duplicate Review Notifications (Mocked, Zero MySQL)', () => {
  const hod = { id: 2, role: 'Department Head', department_id: 10 };

  test('1. Confirmed duplicate & not-duplicate notify each owner about only their own complaint with privacy-safe wording', async () => {
    const { complaints, notifications, dbPool } = makeNotifMockDb();

    const r1 = await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'Private HOD note mentioning Bob' },
      hod,
      null,
      dbPool
    );
    assert.equal(r1.notifications_sent, 2);
    assert.equal(notifications.length, 2);

    // Recipient 6 gets only CLR-0101, never CLR-0102, Alice/Bob, titles, or review_notes
    const n6 = notifications.find((n) => n.recipient_user_id === 6);
    assert.equal(n6.notification_type, 'duplicate_review_confirmed');
    assert.equal(n6.complaint_id, 101);
    assert.ok(n6.message.includes('CLR-0101'));
    assert.equal(n6.message.includes('CLR-0102'), false);
    assert.equal(n6.message.includes('Bob'), false);
    assert.equal(n6.message.includes('Private Title'), false);

    // Recipient 7 gets only CLR-0102
    const n7 = notifications.find((n) => n.recipient_user_id === 7);
    assert.equal(n7.complaint_id, 102);
    assert.ok(n7.message.includes('CLR-0102'));
    assert.equal(n7.message.includes('CLR-0101'), false);

    // Transitioning to not_duplicate sends distinct cleared notification
    const r2 = await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'not_duplicate', review_notes: 'Distinct root cause' },
      hod,
      null,
      dbPool
    );
    assert.equal(r2.notifications_sent, 2);
    assert.equal(notifications[2].notification_type, 'duplicate_review_cleared');
    assert.ok(notifications[2].message.includes('not a duplicate'));

    // Lifecycle statuses untouched
    assert.equal(complaints[0].status, 'in_progress');
    assert.equal(complaints[1].status, 'submitted');
  });

  test('2. Repeated unchanged decision, unauthorized review, and failed review produce zero duplicate notifications', async () => {
    const { notifications, dbPool } = makeNotifMockDb({ sameOwner: true });

    // First review -> 1 notification (same owner owns both complaints)
    await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'Same owner' },
      hod,
      null,
      dbPool
    );
    assert.equal(notifications.length, 1);

    // Repeated identical decision -> 0 new notifications
    const rep = await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'Re-submitted' },
      hod,
      null,
      dbPool
    );
    assert.equal(rep.notifications_sent, 0);
    assert.equal(notifications.length, 1);

    // Unauthorized Student -> 403, 0 notifications
    await assert.rejects(
      () =>
        DuplicateDetectionService.recordDuplicateReview(
          101,
          { potential_duplicate_id: 102, decision: 'not_duplicate' },
          { id: 6, role: 'Student' },
          null,
          dbPool
        ),
      (err) => err.status === 403
    );

    // Failed self-duplicate -> 400, 0 notifications
    await assert.rejects(
      () =>
        DuplicateDetectionService.recordDuplicateReview(
          101,
          { potential_duplicate_id: 101, decision: 'not_duplicate' },
          hod,
          null,
          dbPool
        ),
      (err) => err.status === 400
    );
    assert.equal(notifications.length, 1);
  });

  test('3. Notification persistence failure after commit does not fail the review', async () => {
    const { reviews, notifications, dbPool } = makeNotifMockDb({ failNotificationInsert: true });

    const res = await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'Valid review' },
      hod,
      null,
      dbPool
    );
    assert.equal(res.review_status, 'confirmed_duplicate');
    assert.equal(res.notification_warning, true);
    assert.equal(res.notifications_sent, 0);
    assert.equal(reviews.length, 1);
    assert.equal(notifications.length, 0);
  });
});
