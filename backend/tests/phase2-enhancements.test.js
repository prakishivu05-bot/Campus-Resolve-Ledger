import test from 'node:test';
import assert from 'node:assert/strict';
import { ExternalRoutingService } from '../src/services/external-routing.service.js';
import { EmailService } from '../src/services/email.service.js';
import { ReopenDisputeService } from '../src/services/reopen-dispute.service.js';
import { JourneyTrackerService } from '../src/services/journey-tracker.service.js';
import { ReportingService } from '../src/services/reporting.service.js';
import {
  buildClusterKey,
  calculateDynamicPriority,
  ClusterPriorityService
} from '../src/services/cluster-priority.service.js';
import { DelayJustificationService } from '../src/services/delay-justification.service.js';
import { StaffService } from '../src/services/staff.service.js';
import { ResolutionService } from '../src/services/resolution.service.js';
import { LifecycleOrchestratorService } from '../src/services/lifecycle-orchestrator.service.js';

test('ExternalRoutingService records Exam/Placement referral without closing complaint and blocks unauthorized roles', async () => {
  const queries = [];
  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT * FROM complaints WHERE id = ?')) {
        return [[{ id: 12, complaint_code: 'CLR-0012', status: 'submitted', is_confidential: 1, student_id: 5 }]];
      }
      if (sql.includes('FROM external_departments')) {
        return [[{ id: 2, department_key: 'exam', department_name: 'Examination Cell', official_email: 'exam@uni.edu', portal_url: 'https://exam.uni.edu' }]];
      }
      if (sql.includes('INSERT INTO external_referrals')) {
        return [{ insertId: 99 }];
      }
      return [{ affectedRows: 1 }];
    }
  };
  const mockPool = {
    getConnection: async () => mockConn,
    query: async () => [{ insertId: 1 }]
  };

  const svc = new ExternalRoutingService(mockPool);

  await assert.rejects(
    () => svc.createReferral(12, { external_department_id: 2, referral_summary: 'Hall ticket issue summary text.' }, { id: 5, role: 'Student' }),
    (err) => err.status === 403
  );

  const referral = await svc.createReferral(
    12,
    { external_department_id: 2, referral_summary: 'Hall ticket discrepancy for Semester 5.' },
    { id: 2, role: 'Faculty Admin' }
  );

  assert.equal(referral.referralStatus, 'referred');
  assert.equal(referral.complaintStatus, 'submitted'); // original complaint NOT silently closed
  assert.ok(!queries.some((q) => q.sql.includes("status = 'closed'")));
});

test('ReopenDisputeService enforces Faculty inspection before Faculty Admin false-dispute closure and blocks System Admin', async () => {
  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql) => {
      if (sql.includes('SELECT * FROM complaints WHERE id = ?')) {
        return [[{ id: 44, complaint_code: 'CLR-0044', status: 'reopened', student_id: 10 }]];
      }
      if (sql.includes('FROM complaint_reopen_cycles')) {
        return [[{
          id: 7,
          complaint_id: 44,
          cycle_number: 1,
          faculty_inspection_result: 'already_resolved_not_genuine',
          admin_decision: 'pending',
          assigned_faculty_id: 30,
          faculty_evidence_summary: 'Photo verified working projector'
        }]];
      }
      return [{ affectedRows: 1 }];
    }
  };
  const mockPool = { getConnection: async () => mockConn, query: async () => [{ insertId: 1 }] };
  const svc = new ReopenDisputeService(mockPool);

  // System Admin cannot decide/close false disputes
  await assert.rejects(
    () => svc.decideDispute(44, { decision: 'closed_false_dispute', closure_reason: 'Evidence verified resolved.' }, { id: 1, role: 'System Admin' }),
    (err) => err.status === 403
  );

  // Faculty Admin can close false dispute after inspection verified already_resolved_not_genuine
  const decision = await svc.decideDispute(
    44,
    { decision: 'closed_false_dispute', closure_reason: 'Inspection confirmed issue was already resolved.' },
    { id: 2, role: 'Faculty Admin' }
  );
  assert.equal(decision.status, 'closed');
  assert.equal(decision.decision, 'closed_false_dispute');
});

test('ClusterPriorityService prevents single student inflation and escalates on independent reporters', async () => {
  assert.equal(calculateDynamicPriority(1, 'medium'), 'medium');
  assert.equal(calculateDynamicPriority(3, 'medium'), 'high');
  assert.equal(calculateDynamicPriority(5, 'high'), 'urgent');

  const k1 = buildClusterKey({ category_id: 1, department_id: 2, location: 'Block A Room 204', title: 'Projector not working', description: 'Lamp dead in room 204' });
  const k2 = buildClusterKey({ category_id: 1, department_id: 2, location: 'Room 204 Block A', title: 'Projector dead', description: 'Room 204 projector not working' });
  assert.ok(k1.includes('204') && k2.includes('204'));

  // Same student submitting twice (unique_reporter_count = 1) must NOT escalate
  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql) => {
      if (sql.includes('FROM complaint_cluster_groups')) return [[]];
      if (sql.includes('INSERT INTO complaint_cluster_groups')) return [{ insertId: 10 }];
      if (sql.includes('COUNT(DISTINCT reporter_id)')) return [[{ report_count: 2, unique_reporter_count: 1 }]];
      return [{ affectedRows: 1 }];
    }
  };
  const res = await ClusterPriorityService.evaluateComplaintCluster(
    { id: 88, student_id: 5, category_id: 1, department_id: 2, location: 'Room 204', title: 'Projector issue', description: 'Broken', priority_level: 'medium' },
    { getConnection: async () => mockConn, query: async () => [[]] }
  );
  assert.equal(res.priorityIncreased, false);
  assert.equal(res.currentPriority, 'medium');
});

test('DelayJustificationService enforces HOD role and department isolation without auto-extending commitment', async () => {
  const executed = [];
  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql) => {
      executed.push(sql);
      if (sql.includes('FROM complaints WHERE id = ?')) {
        return [[{ id: 60, complaint_code: 'CLR-0060', department_id: 4, status: 'in_progress', student_id: 11 }]];
      }
      if (sql.includes('FROM commitments')) {
        return [[{ id: 8, original_deadline: '2026-12-10 23:59:59', current_deadline: '2026-12-10 23:59:59' }]];
      }
      return [{ insertId: 12 }];
    }
  };
  const svc = new DelayJustificationService({ getConnection: async () => mockConn, query: async () => [[]] });

  await assert.rejects(
    () => svc.submitDelayJustification(60, { delay_reason: 'Parts delayed', current_progress: 'Ordered', remaining_work: 'Install', revised_expected_date: '2026-12-15' }, { id: 11, role: 'Student' }),
    (err) => err.status === 403
  );

  const res = await svc.submitDelayJustification(
    60,
    { delay_reason: 'Spare part delivery delayed', current_progress: 'Vendor confirmed shipment', remaining_work: 'Final installation', revised_expected_date: '2026-12-15' },
    { id: 20, role: 'HOD', department_id: 4 }
  );
  assert.equal(res.complaintId, 60);
  assert.ok(!executed.some((s) => s.includes('UPDATE commitments')));
});

test('ReportingService scopes HOD reports strictly to HOD department and exports RFC-4180 CSV', async () => {
  let capturedParams = null;
  const mockPool = {
    query: async (sql, params) => {
      if (sql.includes('COUNT(*) AS total_complaints')) {
        capturedParams = params;
        return [[{ total_complaints: 4, resolved_complaints: 2, pending_complaints: 1, in_progress_complaints: 1, avg_resolution_hours: 18.5 }]];
      }
      if (sql.includes('GROUP BY d.id')) return [[{ department_name: 'CSE', count: 4 }]];
      if (sql.includes('GROUP BY c.priority_level')) return [[{ priority_level: 'high', count: 2 }]];
      if (sql.includes('FROM complaints c')) {
        return [[{ id: 1, complaint_code: 'CLR-0001', title: 'Lab, "AC" Issue', status: 'closed', priority_level: 'high', department_name: 'CSE' }]];
      }
      return [[{ cluster_count: 1 }]];
    }
  };

  await assert.rejects(
    () => ReportingService.getUnifiedReport({ id: 5, role: 'Student' }, { period: 'daily' }, mockPool),
    (err) => err.status === 403
  );

  const { csv } = await ReportingService.exportCsvReport(
    { id: 20, role: 'HOD', department_id: 7 },
    { period: 'daily', department_id: 99 }, // should ignore dept 99 and force dept 7
    mockPool
  );
  assert.ok(capturedParams.includes(7) && !capturedParams.includes(99));
  assert.ok(csv.includes('"Lab, ""AC"" Issue"'));
});

test('JourneyTrackerService enforces reporter isolation and builds dynamic stages', async () => {
  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM complaints c')) {
        return [[{ id: 15, complaint_code: 'CLR-0015', status: 'in_progress', student_id: 100, department_id: 2, current_assigned_to: 50, current_assigned_staff_name: 'Dr. Rao', created_at: new Date(), updated_at: new Date() }]];
      }
      if (sql.includes('FROM complaint_status_history')) {
        return [[{ id: 1, new_status: 'submitted', changed_at: new Date() }, { id: 2, new_status: 'in_progress', changed_at: new Date() }]];
      }
      return [[]];
    }
  };

  await assert.rejects(
    () => JourneyTrackerService.getComplaintJourney(15, { id: 999, role: 'Student' }, mockPool),
    (err) => err.status === 404
  );

  const journey = await JourneyTrackerService.getComplaintJourney(15, { id: 100, role: 'Student' }, mockPool);
  assert.equal(journey.whoNeedsToAct, 'Faculty: Dr. Rao');
  assert.ok(journey.stages.some((s) => s.key === 'in_progress' && s.state === 'current'));
});

test('StaffService.getStaffDirectory returns active workload counts and supports search', async () => {
  const mockPool = {
    query: async () => [[{
      id: 31,
      full_name: 'Prof. Anita',
      email: 'anita@campus.edu',
      phone: '9998887776',
      department_id: 2,
      department_name: 'CSE',
      designation: 'Faculty',
      active_assignments_count: 3,
      pending_workload_count: 1,
      is_active: 1
    }]]
  };

  const list = await StaffService.getStaffDirectory({ search: 'Anita' }, { id: 20, role: 'HOD', department_id: 2 }, mockPool);
  assert.equal(list.length, 1);
  assert.equal(list[0].active_assignments_count, 3);
  assert.equal(list[0].pending_workload_count, 1);
  assert.equal(list[0].designation, 'Faculty');
});

test('EmailService rejects unconfigured SMTP with 503 and sends real SMTP email when configured', async () => {
  const unconfigured = new EmailService({ config: { smtpConfigured: false, resendConfigured: false } });
  await assert.rejects(
    () => unconfigured.sendExternalReferralEmail({
      to: 'exam@campus.edu',
      complaintCode: 'CLR-0012',
      complaintTitle: 'Hall ticket issue',
      referralSummary: 'Hall ticket missing subject code.',
      departmentName: 'Exam Department'
    }),
    (err) => err.status === 503
  );

  let sentMail = null;
  const mockTransporter = {
    sendMail: async (mail) => {
      sentMail = mail;
      return { messageId: '<msg-123@smtp.test>', accepted: ['exam@campus.edu'] };
    }
  };
  const configured = new EmailService({
    config: { smtpConfigured: true, resendConfigured: false, from: 'crl@campus.edu' },
    transporter: mockTransporter
  });
  const result = await configured.sendExternalReferralEmail({
    to: 'exam@campus.edu',
    complaintCode: 'CLR-0012',
    complaintTitle: 'Hall ticket issue',
    referralSummary: 'Hall ticket missing subject code.',
    departmentName: 'Exam Department',
    referralId: 99
  });

  assert.equal(result.provider, 'smtp');
  assert.equal(result.messageId, '<msg-123@smtp.test>');
  assert.equal(sentMail.to, 'exam@campus.edu');
  assert.ok(sentMail.subject.includes('CLR-0012'));
  assert.ok(sentMail.text.includes('Hall ticket missing subject code.'));
});

test('ExternalRoutingService.createReferral acquires/releases connection on success and rolls back + releases on failure', async () => {
  let begun = false;
  let committed = false;
  let rolledBack = false;
  let released = false;

  const successConn = {
    beginTransaction: async () => { begun = true; },
    commit: async () => { committed = true; },
    rollback: async () => { rolledBack = true; },
    release: () => { released = true; },
    query: async (sql) => {
      if (sql.includes('SELECT * FROM complaints WHERE id = ?')) {
        return [[{ id: 232, complaint_code: 'CLR-0232', title: 'Exam mark issue', status: 'submitted', is_confidential: 0, student_id: 5 }]];
      }
      if (sql.includes('FROM external_departments')) {
        return [[{ id: 1, department_key: 'exam', department_name: 'Exam Department', official_email: 'exam@campus.edu', portal_url: null }]];
      }
      if (sql.includes('INSERT INTO external_referrals')) {
        return [{ insertId: 101 }];
      }
      return [{ affectedRows: 1 }];
    }
  };

  const svcSuccess = new ExternalRoutingService({
    getConnection: async () => successConn,
    query: async () => [{ insertId: 1 }]
  });

  const created = await svcSuccess.createReferral(
    232,
    { department_type: 'exam', referral_summary: 'Semester 5 internal marks mismatch.' },
    { id: 2, role: 'Faculty Admin' }
  );

  assert.equal(created.id, 101);
  assert.equal(begun, true);
  assert.equal(committed, true);
  assert.equal(rolledBack, false);
  assert.equal(released, true);

  // Failure path: rollback and release must both execute
  let failCommitted = false;
  let failRolledBack = false;
  let failReleased = false;
  const failConn = {
    beginTransaction: async () => {},
    commit: async () => { failCommitted = true; },
    rollback: async () => { failRolledBack = true; },
    release: () => { failReleased = true; },
    query: async (sql) => {
      if (sql.includes('SELECT * FROM complaints WHERE id = ?')) {
        return [[{ id: 232, complaint_code: 'CLR-0232', title: 'Exam mark issue', status: 'submitted', is_confidential: 0, student_id: 5 }]];
      }
      if (sql.includes('FROM external_departments')) {
        throw new Error('Simulated DB failure');
      }
      return [[]];
    }
  };

  const svcFail = new ExternalRoutingService({
    getConnection: async () => failConn,
    query: async () => [[]]
  });

  await assert.rejects(
    () => svcFail.createReferral(
      232,
      { department_type: 'exam', referral_summary: 'Semester 5 internal marks mismatch.' },
      { id: 2, role: 'Faculty Admin' }
    ),
    /Simulated DB failure/
  );
  assert.equal(failCommitted, false);
  assert.equal(failRolledBack, true);
  assert.equal(failReleased, true);
});

test('ExternalRoutingService.listReferralsForComplaint enforces ownership, assignment, and department scope', async () => {
  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM complaints c')) {
        return [[{ id: 300, student_id: 10, reporter_user_id: 10, department_id: 2, is_confidential: 1, current_assigned_to: 31 }]];
      }
      if (sql.includes('FROM external_referrals er')) {
        return [[{ id: 1, complaint_id: 300, department_name: 'Exam Department', referral_status: 'referred' }]];
      }
      return [[]];
    }
  };

  const svc = new ExternalRoutingService(mockPool);

  // Authorized: owning Student, assigned Faculty, same-dept HOD, Faculty Admin
  assert.equal((await svc.listReferralsForComplaint(300, { id: 10, role: 'Student' })).length, 1);
  assert.equal((await svc.listReferralsForComplaint(300, { id: 31, role: 'Faculty', department_id: 2 })).length, 1);
  assert.equal((await svc.listReferralsForComplaint(300, { id: 20, role: 'HOD', department_id: 2 })).length, 1);
  assert.equal((await svc.listReferralsForComplaint(300, { id: 2, role: 'Faculty Admin' })).length, 1);

  // Unauthorized: unauthenticated, unrelated Student, unassigned Faculty, cross-dept HOD
  await assert.rejects(() => svc.listReferralsForComplaint(300, null), (e) => e.status === 401);
  await assert.rejects(() => svc.listReferralsForComplaint(300, { id: 99, role: 'Student' }), (e) => e.status === 404);
  await assert.rejects(() => svc.listReferralsForComplaint(300, { id: 32, role: 'Faculty', department_id: 2 }), (e) => e.status === 404);
  await assert.rejects(() => svc.listReferralsForComplaint(300, { id: 21, role: 'HOD', department_id: 5 }), (e) => e.status === 404);
});

test('ReopenDisputeService.listCycles enforces ownership, assignment, and confidential department scope', async () => {
  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM complaints c')) {
        return [[{ id: 301, student_id: 10, reporter_user_id: 10, department_id: 2, is_confidential: 1, current_assigned_to: 31 }]];
      }
      if (sql.includes('FROM complaint_reopen_cycles rc')) {
        return [[{ id: 1, complaint_id: 301, cycle_number: 1, admin_decision: 'pending' }]];
      }
      return [[]];
    }
  };

  const svc = new ReopenDisputeService(mockPool);

  // Authorized
  assert.equal((await svc.listCycles(301, { id: 10, role: 'Student' })).length, 1);
  assert.equal((await svc.listCycles(301, { id: 31, role: 'Faculty', department_id: 2 })).length, 1);
  assert.equal((await svc.listCycles(301, { id: 20, role: 'HOD', department_id: 2 })).length, 1);
  assert.equal((await svc.listCycles(301, { id: 3, role: 'Management' })).length, 1);

  // Unauthorized
  await assert.rejects(() => svc.listCycles(301, null), (e) => e.status === 401);
  await assert.rejects(() => svc.listCycles(301, { id: 99, role: 'Student' }), (e) => e.status === 404);
  await assert.rejects(() => svc.listCycles(301, { id: 32, role: 'Faculty', department_id: 2 }), (e) => e.status === 404);
  await assert.rejects(() => svc.listCycles(301, { id: 21, role: 'HOD', department_id: 5 }), (e) => e.status === 404);
});

test('ReopenDisputeService.listCycles masks reopened_by and reopened_by_name on confidential complaints for unauthorized roles while preserving non-confidential visibility', async () => {
  let isConfidential = 1;
  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM complaints c')) {
        return [[{
          id: 302,
          student_id: 10,
          reporter_user_id: 10,
          department_id: 2,
          is_confidential: isConfidential,
          current_assigned_to: 31
        }]];
      }
      if (sql.includes('FROM complaint_reopen_cycles rc')) {
        return [[{
          id: 9,
          complaint_id: 302,
          cycle_number: 1,
          reopened_by: 10,
          reopened_by_name: 'Priya Student',
          reopen_reason: 'Drainage still leaking',
          admin_decision: 'pending'
        }]];
      }
      return [[]];
    }
  };

  const svc = new ReopenDisputeService(mockPool);

  // Confidential complaint: assigned Faculty, Management, System Admin get masked identity
  for (const maskedActor of [
    { id: 31, role: 'Faculty', department_id: 2 },
    { id: 50, role: 'Management' },
    { id: 60, role: 'System Admin' }
  ]) {
    const cycles = await svc.listCycles(302, maskedActor);
    assert.equal(cycles[0].reopened_by, null);
    assert.equal(cycles[0].reopened_by_name, 'Confidential Reporter');
    assert.equal(cycles[0].reopen_reason, 'Drainage still leaking');
  }

  // Confidential complaint: Faculty Admin, same-dept HOD, and reporter retain identity
  for (const allowedActor of [
    { id: 40, role: 'Faculty Admin' },
    { id: 20, role: 'HOD', department_id: 2 },
    { id: 10, role: 'Student' }
  ]) {
    const cycles = await svc.listCycles(302, allowedActor);
    assert.equal(cycles[0].reopened_by, 10);
    assert.equal(cycles[0].reopened_by_name, 'Priya Student');
  }

  // Non-confidential complaint: Management, System Admin, and assigned Faculty retain identity
  isConfidential = 0;
  for (const actor of [
    { id: 31, role: 'Faculty', department_id: 2 },
    { id: 50, role: 'Management' },
    { id: 60, role: 'System Admin' }
  ]) {
    const cycles = await svc.listCycles(302, actor);
    assert.equal(cycles[0].reopened_by, 10);
    assert.equal(cycles[0].reopened_by_name, 'Priya Student');
  }
});

test('Cross-endpoint dual confirmation: legacy Student confirm counts for Lifecycle V2 HOD closure, blocks duplicates, ignores stale cycles, and supports pre-005 fallback', async () => {
  let resolutionStatus = 'submitted';
  let complaintStatus = 'awaiting_verification';
  const verifications = [
    // Stale confirmation from previous resolution cycle (resolution_id 100)
    { id: 1, resolution_id: 100, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }
  ];

  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params = []) => {
      if (sql.includes('FROM resolutions')) {
        return [[{ id: 101, complaint_id: 1, status: resolutionStatus, submitted_by: 31 }]];
      }
      if (sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CLR-0001', student_id: 10, department_id: 2, status: complaintStatus }]];
      }
      if (sql.includes('FROM resolution_verifications')) {
        const targetResId = Number(params[0]);
        return [verifications.filter((v) => v.resolution_id === targetResId)];
      }
      if (sql.includes('INSERT INTO resolution_verifications')) {
        const hasRoleLiteral = sql.includes("'Student'");
        verifications.push({
          id: verifications.length + 1,
          resolution_id: params[0],
          verified_by: params[1],
          verifier_role: hasRoleLiteral ? 'Student' : params[2],
          is_legacy: false,
          verification_status: hasRoleLiteral ? 'accepted' : params[3]
        });
        return [{ insertId: verifications.length }];
      }
      if (sql.includes('UPDATE resolutions')) {
        resolutionStatus = 'accepted';
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('UPDATE complaints')) {
        complaintStatus = 'closed';
        return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 1, insertId: 1 }];
    }
  };

  const mockPool = {
    getConnection: async () => mockConn,
    query: async (sql, params) => mockConn.query(sql, params)
  };

  const prevFlag = process.env.LIFECYCLE_V2_ENABLED;
  process.env.LIFECYCLE_V2_ENABLED = 'true';
  const orchestrator = new LifecycleOrchestratorService({ dbPool: mockPool });

  try {
    // 1. Student-only legacy confirmation does NOT close (stale Cycle 1 HOD confirmation is ignored)
    const studentRes = await ResolutionService.verifyResolution(
      101,
      { decision: 'accepted', remarks: 'Confirmed working in lab.' },
      { id: 10, role: 'Student', department_id: 2 },
      '127.0.0.1',
      mockPool
    );
    assert.equal(studentRes.complaint_status, 'awaiting_verification');
    assert.equal(studentRes.resolution_status, 'submitted');
    assert.equal(studentRes.dual_confirmation_pending, true);

    // 2. Duplicate Student confirmation on Lifecycle V2 is rejected with 409 Conflict
    await assert.rejects(
      () => orchestrator.confirmOrDisputeResolution(101, { decision: 'accepted', remarks: 'Duplicate' }, { id: 10, role: 'Student', department_id: 2 }),
      (err) => err.status === 409
    );

    // 3. Duplicate Student confirmation on legacy endpoint is also rejected with 409 Conflict
    await assert.rejects(
      () => ResolutionService.verifyResolution(101, { decision: 'accepted', remarks: 'Duplicate' }, { id: 10, role: 'Student', department_id: 2 }, '127.0.0.1', mockPool),
      (err) => err.status === 409
    );

    // 4. HOD confirms via Lifecycle V2 -> sees Student's legacy confirmation and closes complaint!
    const hodRes = await orchestrator.confirmOrDisputeResolution(
      101,
      { decision: 'accepted', remarks: 'HOD verified completion.' },
      { id: 20, role: 'Department Head', department_id: 2 }
    );
    assert.equal(hodRes.isFinallyResolved, true);
    assert.equal(hodRes.complaintStatus, 'closed');
    assert.equal(hodRes.resolutionStatus, 'accepted');
  } finally {
    process.env.LIFECYCLE_V2_ENABLED = prevFlag;
  }

  // 5. HOD-only Lifecycle V2 confirmation does NOT close (awaits Student)
  let hodOnlyComplaintStatus = 'awaiting_verification';
  const hodOnlyVerifs = [];
  const hodOnlyConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params = []) => {
      if (sql.includes('FROM resolutions')) return [[{ id: 102, complaint_id: 2, status: 'submitted', submitted_by: 31 }]];
      if (sql.includes('FROM complaints')) return [[{ id: 2, complaint_code: 'CLR-0002', student_id: 10, department_id: 2, status: hodOnlyComplaintStatus }]];
      if (sql.includes('FROM resolution_verifications')) return [hodOnlyVerifs];
      if (sql.includes('INSERT INTO resolution_verifications')) {
        hodOnlyVerifs.push({ resolution_id: params[0], verified_by: params[1], verifier_role: params[2], is_legacy: false, verification_status: params[3] });
        return [{ insertId: 1 }];
      }
      return [{ affectedRows: 1, insertId: 1 }];
    }
  };
  process.env.LIFECYCLE_V2_ENABLED = 'true';
  try {
    const orch2 = new LifecycleOrchestratorService({ dbPool: { getConnection: async () => hodOnlyConn } });
    const hodOnly = await orch2.confirmOrDisputeResolution(102, { decision: 'accepted', remarks: 'HOD confirmed.' }, { id: 20, role: 'Department Head', department_id: 2 });
    assert.equal(hodOnly.isFinallyResolved, false);
    assert.equal(hodOnly.complaintStatus, 'awaiting_verification');
    assert.equal(hodOnly.awaitingRole, 'Student');
  } finally {
    process.env.LIFECYCLE_V2_ENABLED = prevFlag;
  }

  // 6. Pre-Migration-005 fallback when verifier_role column does not exist (ER_BAD_FIELD_ERROR / 1054)
  let fallbackUsed = false;
  const legacySchemaConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql) => {
      if (sql.includes('FROM resolutions')) return [[{ id: 103, complaint_id: 3, status: 'submitted', submitted_by: 31 }]];
      if (sql.includes('FROM complaints')) return [[{ id: 3, complaint_code: 'CLR-0003', student_id: 10, department_id: 2, status: 'awaiting_verification' }]];
      if (sql.includes('FROM resolution_verifications')) return [[]];
      if (sql.includes('INSERT INTO resolution_verifications') && sql.includes('verifier_role')) {
        const err = new Error("Unknown column 'verifier_role' in 'field list'");
        err.code = 'ER_BAD_FIELD_ERROR';
        err.errno = 1054;
        throw err;
      }
      if (sql.includes('INSERT INTO resolution_verifications')) {
        fallbackUsed = true;
        return [{ insertId: 1 }];
      }
      return [{ affectedRows: 1, insertId: 1 }];
    }
  };
  const fallbackRes = await ResolutionService.verifyResolution(
    103,
    { decision: 'accepted', remarks: 'Pre-005 schema test' },
    { id: 10, role: 'Student', department_id: 2 },
    '127.0.0.1',
    { getConnection: async () => legacySchemaConn, query: async (s, p) => legacySchemaConn.query(s, p) }
  );
  assert.equal(fallbackUsed, true);
  assert.equal(fallbackRes.complaint_status, 'awaiting_verification');
});
