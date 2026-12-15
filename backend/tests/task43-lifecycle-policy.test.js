import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  LifecyclePolicyService,
  TARGET_LIFECYCLE_STAGES as S
} from '../src/services/lifecycle-policy.service.js';
import { VerificationHistoryService } from '../src/services/verification-history.service.js';

describe('Task 43 — Complaint Verification, Investigation & Dual-Confirmation Policy', () => {
  const admin = { id: 1, role: 'Administrator' };
  const hodCse = { id: 2, role: 'Department Head', department_id: 10 };
  const hodEce = { id: 3, role: 'Department Head', department_id: 20 };
  const staffAssigned = { id: 4, role: 'Staff', department_id: 10 };
  const staffOther = { id: 5, role: 'Staff', department_id: 10 };
  const studentOwner = { id: 6, role: 'Student', department_id: 10 };
  const studentOther = { id: 7, role: 'Student', department_id: 10 };

  const baseComplaint = {
    id: 100,
    student_id: 6,
    department_id: 10,
    current_assigned_to: 4,
    status: S.SUBMITTED
  };

  test('Stage B: Admin verification approval & rejection (mandatory reason)', () => {
    const approved = LifecyclePolicyService.validateTransition({
      complaint: baseComplaint,
      targetStatus: S.ADMIN_VERIFIED,
      user: admin,
      reason: 'Genuine campus issue verified.'
    });
    assert.equal(approved.newStatus, S.ADMIN_VERIFIED);

    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: baseComplaint,
        targetStatus: S.REJECTED,
        user: admin,
        reason: 'no',
        requireReason: true
      }),
      (err) => err.status === 400
    );

    const rejected = LifecyclePolicyService.validateTransition({
      complaint: baseComplaint,
      targetStatus: S.REJECTED,
      user: admin,
      reason: 'Duplicate spam test submission.',
      requireReason: true
    });
    assert.equal(rejected.newStatus, S.REJECTED);
  });

  test('Stage C: HOD departmental verification enforces department scope', () => {
    const adminVerified = { ...baseComplaint, status: S.ADMIN_VERIFIED };
    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: adminVerified,
        targetStatus: S.HOD_VERIFIED,
        user: hodEce,
        reason: 'Accepted'
      }),
      (err) => err.status === 403
    );

    const hodOk = LifecyclePolicyService.validateTransition({
      complaint: adminVerified,
      targetStatus: S.HOD_VERIFIED,
      user: hodCse,
      reason: 'Confirmed within CSE lab scope.'
    });
    assert.equal(hodOk.newStatus, S.HOD_VERIFIED);
  });

  test('Stage D: Staff assignment & investigation permissions; Staff cannot close', () => {
    const assigned = { ...baseComplaint, status: S.ASSIGNED };
    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: assigned,
        targetStatus: S.IN_PROGRESS,
        user: staffOther
      }),
      (err) => err.status === 403
    );

    const inProg = LifecyclePolicyService.validateTransition({
      complaint: assigned,
      targetStatus: S.IN_PROGRESS,
      user: staffAssigned,
      reason: 'Started inspection.'
    });
    assert.equal(inProg.newStatus, S.IN_PROGRESS);

    // Staff cannot mark closed directly
    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: { ...baseComplaint, status: S.IN_PROGRESS },
        targetStatus: S.CLOSED,
        user: staffAssigned
      }),
      (err) => err.status === 400
    );
  });

  test('Stages E & F: Dual confirmation requires BOTH HOD and Student (neither alone closes)', () => {
    const awaiting = { ...baseComplaint, status: S.AWAITING_CONFIRMATION };
    const resolution = { id: 50, complaint_id: 100, status: 'submitted' };

    // Student accepts first -> NOT closed yet, awaits HOD
    const studentFirst = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaiting,
      resolution,
      existingVerifications: [],
      user: studentOwner,
      decision: 'accepted'
    });
    assert.equal(studentFirst.isFinallyResolved, false);
    assert.equal(studentFirst.complaintStatus, S.AWAITING_CONFIRMATION);
    assert.equal(studentFirst.awaitingRole, 'Department Head');

    // Duplicate Student acceptance blocked (409)
    assert.throws(
      () => LifecyclePolicyService.evaluateDualConfirmation({
        complaint: awaiting,
        resolution,
        existingVerifications: [{ verifier_role: 'Student', verification_status: 'accepted' }],
        user: studentOwner,
        decision: 'accepted'
      }),
      (err) => err.status === 409
    );

    // HOD accepts first -> NOT closed yet, awaits Student
    const hodFirst = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaiting,
      resolution,
      existingVerifications: [],
      user: hodCse,
      decision: 'accepted'
    });
    assert.equal(hodFirst.isFinallyResolved, false);
    assert.equal(hodFirst.awaitingRole, 'Student');

    // Second confirmation (Student after HOD) -> NOW closed
    const finalized = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaiting,
      resolution,
      existingVerifications: [{ verifier_role: 'Department Head', verification_status: 'accepted' }],
      user: studentOwner,
      decision: 'accepted'
    });
    assert.equal(finalized.isFinallyResolved, true);
    assert.equal(finalized.complaintStatus, S.CLOSED);
    assert.equal(finalized.resolutionStatus, 'accepted');
  });

  test('Stage E & G: HOD request for further work or Student dispute reopens with history', () => {
    const awaiting = { ...baseComplaint, status: S.AWAITING_CONFIRMATION };
    const resolution = { id: 50, complaint_id: 100, status: 'submitted' };

    // Missing remarks rejected
    assert.throws(
      () => LifecyclePolicyService.evaluateDualConfirmation({
        complaint: awaiting,
        resolution,
        user: hodCse,
        decision: 'disputed',
        remarks: ''
      }),
      (err) => err.status === 400
    );

    const hodReopen = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaiting,
      resolution,
      user: hodCse,
      decision: 'disputed',
      remarks: 'Evidence photo is blurry; please re-test projector.'
    });
    assert.equal(hodReopen.complaintStatus, S.REOPENED);
    assert.equal(hodReopen.isFinallyResolved, false);
    assert.equal(hodReopen.cycleIncrement, 1);

    // Closed complaint can be reopened by Student owner
    const closed = { ...baseComplaint, status: S.CLOSED };
    const reopenedFromClosed = LifecyclePolicyService.validateTransition({
      complaint: closed,
      targetStatus: S.REOPENED,
      user: studentOwner,
      reason: 'Issue recurred after 2 days.',
      requireReason: true
    });
    assert.equal(reopenedFromClosed.newStatus, S.REOPENED);
  });

  test('Enforces concurrent transition guard, cross-student isolation, and role boundaries', () => {
    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: { ...baseComplaint, status: S.ASSIGNED },
        expectedCurrentStatus: S.SUBMITTED,
        targetStatus: S.IN_PROGRESS,
        user: staffAssigned
      }),
      (err) => err.status === 409
    );

    assert.throws(
      () => LifecyclePolicyService.validateScope(baseComplaint, studentOther),
      (err) => err.status === 404
    );
  });

  test('Task 43.1: Previous-cycle confirmations & NULL/invalid verifier roles do not satisfy a new cycle', () => {
    const awaitingCycle2 = { ...baseComplaint, status: S.AWAITING_CONFIRMATION };
    const resolutionCycle2 = { id: 52, complaint_id: 100, cycle_number: 2, status: 'submitted' };

    const staleAndInvalidVerifications = [
      // Stale confirmation from Cycle 1 (resolution_id 51)
      { resolution_id: 51, verifier_role: 'Department Head', verification_status: 'accepted' },
      // Legacy/NULL or invalid verifier_role on Cycle 2
      { resolution_id: 52, verifier_role: null, verification_status: 'accepted' },
      { resolution_id: 52, verifier_role: 'Administrator', verification_status: 'accepted' }
    ];

    const studentCycle2 = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaitingCycle2,
      resolution: resolutionCycle2,
      existingVerifications: staleAndInvalidVerifications,
      user: studentOwner,
      decision: 'accepted'
    });

    // Must NOT close because Cycle 1 HOD confirmation & invalid roles do not count for Cycle 2
    assert.equal(studentCycle2.isFinallyResolved, false);
    assert.equal(studentCycle2.complaintStatus, S.AWAITING_CONFIRMATION);
    assert.equal(studentCycle2.awaitingRole, 'Department Head');

    // Now HOD confirms Cycle 2 -> closes cleanly
    const hodCycle2 = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: awaitingCycle2,
      resolution: resolutionCycle2,
      existingVerifications: [
        ...staleAndInvalidVerifications,
        { resolution_id: 52, verifier_role: 'Student', verification_status: 'accepted' }
      ],
      user: hodCse,
      decision: 'accepted'
    });
    assert.equal(hodCycle2.isFinallyResolved, true);
    assert.equal(hodCycle2.complaintStatus, S.CLOSED);
  });

  test('Task 43.1: Rejects missing actor, invalid verifier role, non-submitted resolution, and invalid post-reopen transition', () => {
    const awaiting = { ...baseComplaint, status: S.AWAITING_CONFIRMATION };

    assert.throws(
      () => LifecyclePolicyService.evaluateDualConfirmation({
        complaint: awaiting,
        resolution: { id: 50, status: 'submitted' },
        user: { role: 'Student' }, // missing id
        decision: 'accepted'
      }),
      (err) => err.status === 401
    );

    assert.throws(
      () => LifecyclePolicyService.evaluateDualConfirmation({
        complaint: awaiting,
        resolution: { id: 50, status: 'submitted' },
        user: admin, // invalid verifier role for dual confirmation
        decision: 'accepted'
      }),
      (err) => err.status === 403
    );

    assert.throws(
      () => LifecyclePolicyService.evaluateDualConfirmation({
        complaint: awaiting,
        resolution: { id: 50, status: 'disputed' }, // already disputed resolution
        user: studentOwner,
        decision: 'accepted'
      }),
      (err) => err.status === 409
    );

    // Invalid direct transition from reopened -> closed without new investigation/resolution
    assert.throws(
      () => LifecyclePolicyService.validateTransition({
        complaint: { ...baseComplaint, status: S.REOPENED },
        targetStatus: S.CLOSED,
        user: hodCse
      }),
      (err) => err.status === 400
    );

    // HOD can verify a reopened complaint as genuine (hod_verified -> assigned) or reject it as not genuine
    const hodVerifiedReopen = LifecyclePolicyService.validateTransition({
      complaint: { ...baseComplaint, status: S.REOPENED },
      targetStatus: S.HOD_VERIFIED,
      user: hodCse,
      reason: 'Confirmed unresolved during HOD review.'
    });
    assert.equal(hodVerifiedReopen.newStatus, S.HOD_VERIFIED);

    const hodAssignedAfterVerify = LifecyclePolicyService.validateTransition({
      complaint: { ...baseComplaint, status: S.HOD_VERIFIED },
      targetStatus: S.ASSIGNED,
      user: hodCse
    });
    assert.equal(hodAssignedAfterVerify.newStatus, S.ASSIGNED);

    const hodRejectedReopen = LifecyclePolicyService.validateTransition({
      complaint: { ...baseComplaint, status: S.REOPENED },
      targetStatus: S.REJECTED,
      user: hodCse,
      reason: 'Reopen request is not genuine; issue is already resolved.',
      requireReason: true
    });
    assert.equal(hodRejectedReopen.newStatus, S.REJECTED);
  });

  test('Task 43.2: Enforces lifecycle invariants and preserves legacy/duplicate historical records', () => {
    // 1. Closed complaint without accepted resolution -> invariant violation
    assert.throws(
      () => LifecyclePolicyService.assertLifecycleInvariants({
        complaint: { ...baseComplaint, status: S.CLOSED },
        resolution: { id: 50, status: 'submitted' },
        verifications: []
      }),
      (err) => err.status === 409 && err.message.includes('closed without an accepted resolution')
    );

    // 2. Accepted resolution with only one confirmation -> invariant violation
    assert.throws(
      () => LifecyclePolicyService.assertLifecycleInvariants({
        complaint: { ...baseComplaint, status: S.AWAITING_CONFIRMATION },
        resolution: { id: 50, status: 'accepted' },
        verifications: [{ resolution_id: 50, verifier_role: 'Student', verification_status: 'accepted', is_legacy: false }]
      }),
      (err) => err.status === 409 && err.message.includes('both Student and Department Head')
    );

    // 3. Awaiting verification without active submitted resolution -> invariant violation
    assert.throws(
      () => LifecyclePolicyService.assertLifecycleInvariants({
        complaint: { ...baseComplaint, status: S.AWAITING_CONFIRMATION },
        resolution: { id: 50, status: 'disputed' }
      }),
      (err) => err.status === 409 && err.message.includes('active submitted resolution')
    );

    // 4. Legacy & duplicate historical rows (is_legacy=true) do not satisfy or block new-cycle confirmations
    const duplicateLegacyRows = [
      { resolution_id: 50, verifier_role: 'Student', verification_status: 'accepted', is_legacy: true },
      { resolution_id: 50, verifier_role: 'Student', verification_status: 'accepted', is_legacy: true },
      { resolution_id: 50, verifier_role: null, verification_status: 'accepted', is_legacy: true }
    ];
    const studentRes = LifecyclePolicyService.evaluateDualConfirmation({
      complaint: { ...baseComplaint, status: S.AWAITING_CONFIRMATION },
      resolution: { id: 50, status: 'submitted' },
      existingVerifications: duplicateLegacyRows,
      user: studentOwner,
      decision: 'accepted'
    });
    assert.equal(studentRes.isFinallyResolved, false);
    assert.equal(studentRes.awaitingRole, 'Department Head');
  });

  test('Task 43.2/43.3/43.4/43.5: Migration 005 definition-level inspector detects all 5 states & trigger conflicts', () => {
    assert.equal(LifecyclePolicyService.inspectMigration005State({}).status, 'clean_unapplied');
    assert.equal(
      LifecyclePolicyService.inspectMigration005State({
        complaintsStatusEnum: [
          'submitted', 'admin_verified', 'hod_verified', 'under_review',
          'assigned', 'in_progress', 'awaiting_verification', 'reopened',
          'resolved', 'closed', 'rejected'
        ],
        complaintCols: ['admin_verified_by', 'admin_verified_at', 'hod_verified_by', 'hod_verified_at'],
        complaintFks: ['fk_complaints_admin_verified_by', 'fk_complaints_hod_verified_by'],
        resolutionCols: ['cycle_number'],
        resolutionIndexes: ['uq_resolutions_complaint_cycle'],
        verifCols: ['verifier_role', 'is_legacy', 'active_resolution_id', 'active_verifier_role'],
        verifIndexes: ['uq_res_verif_active_role'],
        verifConstraints: ['chk_res_verif_active_role_not_null'],
        tables: ['complaint_verification_history'],
        historyConstraints: ['chk_cvh_stage_actor', 'chk_cvh_stage_decision'],
        historyFks: [{ constraint_name: 'fk_cvh_department', delete_rule: 'RESTRICT', update_rule: 'RESTRICT' }],
        triggers: [
          {
            trigger_name: 'trg_cvh_no_update',
            event_object_table: 'complaint_verification_history',
            action_timing: 'BEFORE',
            event_manipulation: 'UPDATE',
            action_statement: "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'prohibited'"
          },
          {
            trigger_name: 'trg_cvh_no_delete',
            event_object_table: 'complaint_verification_history',
            action_timing: 'BEFORE',
            event_manipulation: 'DELETE',
            action_statement: "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'prohibited'"
          }
        ]
      }).status,
      'applied'
    );
    const partial = LifecyclePolicyService.inspectMigration005State({
      complaintCols: ['admin_verified_by', 'admin_verified_at', 'hod_verified_by', 'hod_verified_at'],
      resolutionCols: []
    });
    assert.equal(partial.status, 'partially_applied');
    assert.equal(partial.missing.resolutionCols, true);
    assert.equal(partial.missing.historyTriggers, true);

    const drift = LifecyclePolicyService.inspectMigration005State({
      baselineResolutionCols: [] // missing submitted_at
    });
    assert.equal(drift.status, 'unexpected_schema_drift');

    // Same-named trigger on wrong table or missing SIGNAL -> conflicting_preexisting_objects
    const wrongTrigger = LifecyclePolicyService.inspectMigration005State({
      triggers: [
        {
          trigger_name: 'trg_cvh_no_update',
          event_object_table: 'other_table',
          action_timing: 'AFTER',
          event_manipulation: 'UPDATE',
          action_statement: 'SET @x = 1'
        }
      ]
    });
    assert.equal(wrongTrigger.status, 'conflicting_preexisting_objects');

    // Non-RESTRICT history FK -> conflicting_preexisting_objects
    const badFk = LifecyclePolicyService.inspectMigration005State({
      historyFks: [{ constraint_name: 'fk_cvh_department', delete_rule: 'SET NULL', update_rule: 'CASCADE' }]
    });
    assert.equal(badFk.status, 'conflicting_preexisting_objects');
  });

  test('Task 43.5/43.6: Verification history stage/actor/department invariants & MySQL 8.0.16+ version gate', () => {
    assert.equal(
      LifecyclePolicyService.validateVerificationHistoryEvent({
        stage: 'admin_triage',
        decision: 'approved',
        actor_role: 'Administrator',
        department_id: null
      }),
      true
    );
    assert.throws(
      () => LifecyclePolicyService.validateVerificationHistoryEvent({
        stage: 'admin_triage',
        decision: 'approved',
        actor_role: 'Administrator',
        department_id: 2
      }),
      (err) => err.status === 400
    );
    assert.throws(
      () => LifecyclePolicyService.validateVerificationHistoryEvent({
        stage: 'hod_triage',
        decision: 'approved',
        actor_role: 'Department Head',
        department_id: null
      }),
      (err) => err.status === 400
    );
    assert.equal(
      LifecyclePolicyService.validateVerificationHistoryEvent({
        stage: 'hod_triage',
        decision: 'reassigned',
        actor_role: 'Department Head',
        department_id: 2,
        department_name_snapshot: 'Computer Science and Engineering'
      }),
      true
    );
    assert.throws(
      () => LifecyclePolicyService.validateVerificationHistoryEvent({
        stage: 'hod_triage',
        decision: 'approved',
        actor_role: 'Department Head',
        department_id: 2,
        department_name_snapshot: '   '
      }),
      (err) => err.status === 400
    );

    assert.equal(LifecyclePolicyService.assertMySqlVersionSupportsCheck('8.0.46').version, '8.0.46');
    assert.equal(LifecyclePolicyService.assertMySqlVersionSupportsCheck('8.0.16-0ubuntu0').version, '8.0.16');
    assert.throws(() => LifecyclePolicyService.assertMySqlVersionSupportsCheck('8.0.15'), /8\.0\.16/);
    assert.throws(() => LifecyclePolicyService.assertMySqlVersionSupportsCheck('5.7.44'), /8\.0\.16/);
    assert.throws(() => LifecyclePolicyService.assertMySqlVersionSupportsCheck('10.6.12-MariaDB'), /Unsupported/);
  });

  test('Task 43.6: Quote-aware SQL parser handles semicolons in SIGNAL strings, escaped quotes, CTEs & multi-line ALTERs', async () => {
    const complexSql = `
      -- Leading comment with ; semicolon
      ALTER TABLE \`complaints\`
        MODIFY COLUMN \`status\` ENUM('submitted', 'closed') NOT NULL DEFAULT 'submitted';
      WITH ranked AS (SELECT id FROM resolutions)
      UPDATE resolutions r JOIN ranked rr ON r.id = rr.id SET r.cycle_number = 1;
      CREATE TRIGGER \`trg_cvh_no_update\`
      BEFORE UPDATE ON \`complaint_verification_history\`
      FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; updates are prohibited. It''s immutable.';
      CREATE TRIGGER \`trg_cvh_no_delete\`
      BEFORE DELETE ON \`complaint_verification_history\`
      FOR EACH ROW
        SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'complaint_verification_history is append-only; deletes are prohibited.';
    `;

    const stmts = LifecyclePolicyService.parseMigrationStatements(complexSql);
    assert.equal(stmts.length, 4);
    assert.ok(stmts[2].includes("updates are prohibited. It''s immutable."));
    assert.ok(stmts[3].includes('deletes are prohibited.'));

    // Sequential runner stops immediately on failure and preserves cause + statementIndex
    const executed = [];
    const failingExecutor = {
      query: async (stmt) => {
        executed.push(stmt);
        if (executed.length === 2) {
          throw new Error('Simulated DDL failure');
        }
      }
    };

    await assert.rejects(
      () =>
        LifecyclePolicyService.executeMigrationStatements(failingExecutor, complexSql, {
          versionString: '8.0.46',
          inspectState: { status: 'clean_unapplied' }
        }),
      (err) =>
        err.statementIndex === 2 &&
        err.cause?.message === 'Simulated DDL failure' &&
        err.failedStatement.includes('UPDATE resolutions')
    );
    assert.equal(executed.length, 2); // Stopped immediately; did not execute statements 3 & 4
  });

  test('Task 43.3/43.4: Legacy resolution cycle reconciliation validates submitted_at and rejects missing/ambiguous timestamps', () => {
    const legacyResolutions = [
      { id: 12, complaint_id: 200, submitted_at: '2026-10-05T10:00:00Z' },
      { id: 10, complaint_id: 200, submitted_at: '2026-10-01T09:00:00Z' },
      { id: 11, complaint_id: 200, submitted_at: '2026-10-03T11:00:00Z' },
      { id: 15, complaint_id: 201, submitted_at: '2026-10-02T08:00:00Z' }
    ];

    const reconciled = LifecyclePolicyService.reconcileLegacyResolutionCycles(legacyResolutions);
    assert.deepEqual(reconciled, [
      { id: 10, complaint_id: 200, cycle_number: 1 },
      { id: 11, complaint_id: 200, cycle_number: 2 },
      { id: 12, complaint_id: 200, cycle_number: 3 },
      { id: 15, complaint_id: 201, cycle_number: 1 }
    ]);

    assert.throws(
      () => LifecyclePolicyService.reconcileLegacyResolutionCycles([{ id: 1, complaint_id: 200 }]),
      (err) => err.status === 409 && err.message.includes("missing 'submitted_at'")
    );

    assert.throws(
      () => LifecyclePolicyService.reconcileLegacyResolutionCycles([
        { id: 21, complaint_id: 300, submitted_at: '2026-10-01T09:00:00Z' },
        { id: 22, complaint_id: 300, submitted_at: '2026-10-01T09:00:00Z' }
      ]),
      (err) => err.status === 409 && err.message.includes('Ambiguous historical resolution ordering')
    );
  });

  test('Task 43.4: Active verification requires non-NULL role while legacy verification preserves NULL role', () => {
    assert.equal(
      LifecyclePolicyService.assertActiveVerificationRecordIntegrity({ is_legacy: true, verifier_role: null }),
      true
    );
    assert.equal(
      LifecyclePolicyService.assertActiveVerificationRecordIntegrity({ is_legacy: false, verifier_role: 'Student' }),
      true
    );
    assert.throws(
      () => LifecyclePolicyService.assertActiveVerificationRecordIntegrity({ is_legacy: false, verifier_role: null }),
      (err) => err.status === 400
    );
  });

  test('Task 43.7: VerificationHistoryService ignores forged actor/role/snapshot, enforces HOD dept, and preserves renamed dept snapshot', async () => {
    const inserts = [];
    let deptName = 'Computer Science and Engineering';
    const mockConn = {
      query: async (sql, params) => {
        if (sql.includes('FROM departments')) {
          return [[{ id: 10, department_name: deptName }]];
        }
        if (sql.includes('INSERT INTO complaint_verification_history')) {
          inserts.push(params);
          return [{ insertId: 701 }];
        }
        return [[]];
      }
    };

    const recorded = await VerificationHistoryService.recordTriageDecision(mockConn, {
      complaint: { id: 100, department_id: 10 },
      stage: 'hod_triage',
      decision: 'approved',
      authenticatedUser: { id: 2, role: 'Department Head', department_id: 10 },
      actor_user_id: 999,
      actor_role: 'Administrator',
      department_name_snapshot: 'Forged Dept',
      remarks: 'Verified departmental relevance.'
    });

    assert.equal(recorded.actor_user_id, 2);
    assert.equal(recorded.actor_role, 'Department Head');
    assert.equal(recorded.department_name_snapshot, 'Computer Science and Engineering');

    deptName = 'AI & Data Science';
    assert.equal(recorded.department_name_snapshot, 'Computer Science and Engineering');

    await assert.rejects(
      () => VerificationHistoryService.recordTriageDecision(mockConn, {
        complaint: { id: 100, department_id: 10 },
        stage: 'hod_triage',
        decision: 'approved',
        authenticatedUser: { id: 3, role: 'Department Head', department_id: 20 }
      }),
      (err) => err.status === 403
    );

    deptName = '   ';
    await assert.rejects(
      () => VerificationHistoryService.recordTriageDecision(mockConn, {
        complaint: { id: 100, department_id: 10 },
        stage: 'hod_triage',
        decision: 'approved',
        authenticatedUser: { id: 2, role: 'Department Head', department_id: 10 }
      }),
      (err) => err.status === 400
    );

    const adminRec = await VerificationHistoryService.recordTriageDecision(mockConn, {
      complaint: { id: 100, department_id: 10 },
      stage: 'admin_triage',
      decision: 'approved',
      authenticatedUser: { id: 1, role: 'Administrator' }
    });
    assert.equal(adminRec.department_id, null);
    assert.equal(adminRec.department_name_snapshot, null);
  });
});
