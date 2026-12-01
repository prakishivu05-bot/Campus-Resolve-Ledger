import http from 'http';
import crypto from 'crypto';
import pool from '../src/config/database.js';
import app from '../src/app.js';
import { signToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';
import { SchedulerService } from '../src/services/scheduler.service.js';
import { CommitmentService, formatToMysqlDateTime } from '../src/services/commitment.service.js';
import { loadEscalationPolicy } from '../src/config/escalation-policy.js';
import { createAuditShutdown } from '../src/utils/audit-shutdown.js';
import { cleanupAuditFixtures } from '../src/utils/audit-cleanup.js';

let server;
let baseUrl;
const results = [];

function record(name, passed, details = '') {
  results.push({ name, passed, details });
  console.log(`  ${passed ? '✔ PASS' : '✖ FAIL'} | ${name}${details ? ' | ' + details : ''}`);
}

async function req(path, token, method = 'GET', body = null) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Connection: 'close',
      Authorization: `Bearer ${token}`
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, data: await res.json() };
}

async function run() {
  console.log('================================================================');
  console.log('TASK 20.3 — REAL MYSQL AUDIT, ISOLATION & CONCURRENCY PROOF');
  console.log('================================================================\n');

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ts = Date.now();
  const runTag = `T20_${ts}_${crypto.randomUUID().slice(0, 6)}`;
  const deptName = `T20 Dept ${runTag}`;
  const deptName2 = `T20 Dept2 ${runTag}`;
  const deptNameNoHod = `T20 DeptNoHOD ${runTag}`;
  const deptNames = [deptName, deptName2, deptNameNoHod];
  const complaintCode1 = `T20-E1-${runTag}`;
  const complaintCode2 = `T20-R3-${runTag}`;
  const complaintCodeR1 = `T20-R1-${runTag}`;
  const complaintCodeE2 = `T20-E2-${runTag}`;
  const complaintCodeNoHod = `T20-NH-${runTag}`;
  const complaintCodeReassign = `T20-RA-${runTag}`;
  const complaintCodes = [
    complaintCode1,
    complaintCode2,
    complaintCodeR1,
    complaintCodeE2,
    complaintCodeNoHod,
    complaintCodeReassign
  ];

  const createdUserIds = [];
  const createdDeptIds = [];
  const createdComplaintIds = [];
  const createdCommitmentIds = [];
  const createdExtensionIds = [];
  const createdResolutionIds = [];
  const createdEscalationIds = [];

  try {
    // 1. Check schema state (004 migration status)
    const [escCols] = await pool.query('SHOW COLUMNS FROM escalations');
    const escColNames = escCols.map((c) => c.Field);
    const [remTables] = await pool.query("SHOW TABLES LIKE 'reminder_dispatches'");
    const has004 = escColNames.includes('acknowledged_by') && remTables.length === 1;
    console.log(`Schema 004 applied?: ${has004}`);

    // 2. Mandatory MySQL Advisory Lock Concurrency Proof (independent connections)
    console.log('\n--- 1. MYSQL ADVISORY LOCK CONCURRENCY PROOF ---');
    let connA = null;
    let connB = null;
    let lockA = { acq: 0 };
    let lockB = { acq: 0 };
    let lockBAfter = { acq: 0 };
    try {
      connA = await pool.getConnection();
      connB = await pool.getConnection();
      [[lockA]] = await connA.query("SELECT GET_LOCK('crl_escalation_scheduler', 0) AS acq");
      [[lockB]] = await connB.query("SELECT GET_LOCK('crl_escalation_scheduler', 0) AS acq");
      await connA.query("SELECT RELEASE_LOCK('crl_escalation_scheduler')");
      [[lockBAfter]] = await connB.query("SELECT GET_LOCK('crl_escalation_scheduler', 0) AS acq");
      await connB.query("SELECT RELEASE_LOCK('crl_escalation_scheduler')");
    } finally {
      if (connA) {
        await connA.query("SELECT RELEASE_LOCK('crl_escalation_scheduler')").catch(() => {});
        connA.release();
      }
      if (connB) {
        await connB.query("SELECT RELEASE_LOCK('crl_escalation_scheduler')").catch(() => {});
        connB.release();
      }
    }

    record(
      'Two independent MySQL connections contend on GET_LOCK: only 1 acquires at a time, then releases cleanly',
      Number(lockA.acq) === 1 && Number(lockB.acq) === 0 && Number(lockBAfter.acq) === 1,
      `connA=${lockA.acq}, connB_while_held=${lockB.acq}, connB_after_release=${lockBAfter.acq}`
    );

    // 3. Provision isolated test records
    const pwHash = await hashPassword('Audit20@123');
    const [roles] = await pool.query('SELECT id, role_name FROM roles');
    const roleId = (n) => roles.find((r) => r.role_name === n).id;

    const [d1] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, 'T20 Isolated Audit Dept', 1)`,
      [deptName]
    );
    const deptId = d1.insertId;
    createdDeptIds.push(deptId);

    const [d2] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, 'T20 Isolated Audit Dept 2', 1)`,
      [deptName2]
    );
    const deptId2 = d2.insertId;
    createdDeptIds.push(deptId2);

    const [dNoHod] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, 'T20 Isolated Audit Dept No HOD', 1)`,
      [deptNameNoHod]
    );
    const deptIdNoHod = dNoHod.insertId;
    createdDeptIds.push(deptIdNoHod);

    const mkUser = async (name, email, role, dId = deptId, stuId = null) => {
      const [u] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [name, email, pwHash, roleId(role), dId, stuId]
      );
      createdUserIds.push(u.insertId);
      return u.insertId;
    };

    const hodId = await mkUser(`T20 HOD ${runTag}`, `t20_hod_${runTag}@audit.test`, 'Department Head');
    const newHodId = await mkUser(`T20 NewHOD ${runTag}`, `t20_newhod_${runTag}@audit.test`, 'Department Head', deptId);
    const hod2Id = await mkUser(`T20 HOD2 ${runTag}`, `t20_hod2_${runTag}@audit.test`, 'Department Head', deptId2);
    const staffId = await mkUser(`T20 Staff ${runTag}`, `t20_staff_${runTag}@audit.test`, 'Staff');
    const staff2Id = await mkUser(`T20 Staff2 ${runTag}`, `t20_staff2_${runTag}@audit.test`, 'Staff', deptId);
    const staffDept2Id = await mkUser(`T20 StaffD2 ${runTag}`, `t20_staffd2_${runTag}@audit.test`, 'Staff', deptId2);
    const stuId = await mkUser(`T20 Student ${runTag}`, `t20_stu_${runTag}@audit.test`, 'Student', deptId, `T20S_${runTag}`);
    const adminId = await mkUser(`T20 Admin ${runTag}`, `t20_admin_${runTag}@audit.test`, 'Administrator', null);
    await pool.query('UPDATE departments SET department_head_id = ? WHERE id = ?', [hodId, deptId]);
    await pool.query('UPDATE departments SET department_head_id = ? WHERE id = ?', [hod2Id, deptId2]);

    // Fixture 1: Overdue commitment (E1) + Approaching/Pending Extension (R2)
    const [c1] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 Overdue Test', 'Testing overdue commitment escalation in real MySQL.', 'Lab 20', 'high', 'in_progress')`,
      [complaintCode1, stuId, deptId]
    );
    const complaintId1 = c1.insertId;
    createdComplaintIds.push(complaintId1);

    const pastDeadline = formatToMysqlDateTime(new Date(Date.now() - 2 * 3600 * 1000));
    const [cm1] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'Fix overdue server rack', 'Rack operational', ?, ?, 'active')`,
      [complaintId1, staffId, deptId, staffId, pastDeadline, pastDeadline]
    );
    const commitmentId1 = cm1.insertId;
    createdCommitmentIds.push(commitmentId1);

    // Fixture 2 (R2): Pending extension >= 25h old on an active commitment
    const futureDeadline = formatToMysqlDateTime(new Date(Date.now() + 48 * 3600 * 1000));
    const requestedDeadline = formatToMysqlDateTime(new Date(Date.now() + 72 * 3600 * 1000));
    const [cm2] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'R2 test commitment', 'Extension reviewed', ?, ?, 'active')`,
      [complaintId1, staffId, deptId, staffId, futureDeadline, futureDeadline]
    );
    const commitmentId2 = cm2.insertId;
    createdCommitmentIds.push(commitmentId2);

    const oldRequestedAt = formatToMysqlDateTime(new Date(Date.now() - 25 * 3600 * 1000));
    const [extRes] = await pool.query(
      `INSERT INTO deadline_extensions (commitment_id, previous_deadline, requested_deadline, reason, requested_by, approval_status, requested_at)
       VALUES (?, ?, ?, 'R2 audit pending extension test', ?, 'pending', ?)`,
      [commitmentId2, futureDeadline, requestedDeadline, staffId, oldRequestedAt]
    );
    const extensionId = extRes.insertId;
    createdExtensionIds.push(extensionId);

    // Fixture 3 (R3): Awaiting verification complaint + resolution >= 49h old
    const [c2] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 R3 Verification Test', 'Testing pending student verification reminder in real MySQL.', 'Lab 21', 'medium', 'awaiting_verification')`,
      [complaintCode2, stuId, deptId]
    );
    const complaintId2 = c2.insertId;
    createdComplaintIds.push(complaintId2);

    const oldSubmittedAt = formatToMysqlDateTime(new Date(Date.now() - 49 * 3600 * 1000));
    const [resIns] = await pool.query(
      `INSERT INTO resolutions (complaint_id, commitment_id, submitted_by, resolution_description, submitted_at, status)
       VALUES (?, NULL, ?, 'R3 audit resolution pending student verification.', ?, 'submitted')`,
      [complaintId2, staffId, oldSubmittedAt]
    );
    const resolutionId = resIns.insertId;
    createdResolutionIds.push(resolutionId);

    // Fixture 4 (R1): Active commitment with deadline inside R1 window (12h < 24h)
    const [cR1] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 R1 Approaching Test', 'Testing approaching deadline reminder in real MySQL.', 'Lab 22', 'medium', 'in_progress')`,
      [complaintCodeR1, stuId, deptId]
    );
    const complaintIdR1 = cR1.insertId;
    createdComplaintIds.push(complaintIdR1);

    const approachingDeadline = formatToMysqlDateTime(new Date(Date.now() + 12 * 3600 * 1000));
    const [cmR1] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'R1 approaching test', 'Reminder sent once', ?, ?, 'active')`,
      [complaintIdR1, staffId, deptId, staffId, approachingDeadline, approachingDeadline]
    );
    const commitmentIdR1 = cmR1.insertId;
    createdCommitmentIds.push(commitmentIdR1);

    // 4. Scoped Scheduler Ticks (R1, E1, R2, R3 + Concurrent Tick + Repeat Deduplication)
    console.log('\n--- 2. SCOPED R1, E1, R2, R3 & CONCURRENT TICKS ---');
    const policy = loadEscalationPolicy({});
    const auditScope = {
      commitmentIds: [commitmentId1, commitmentId2, commitmentIdR1],
      extensionIds: [extensionId],
      resolutionIds: [resolutionId]
    };

    const [tick1, tick2] = await Promise.all([
      SchedulerService.runSchedulerTick(pool, policy, auditScope),
      SchedulerService.runSchedulerTick(pool, policy, auditScope)
    ]);

    const [cmAfter] = await pool.query('SELECT status FROM commitments WHERE id = ?', [commitmentId1]);
    const [cmR1After] = await pool.query('SELECT status FROM commitments WHERE id = ?', [commitmentIdR1]);
    const [escRows] = await pool.query('SELECT * FROM escalations WHERE commitment_id = ?', [commitmentId1]);
    escRows.forEach((e) => createdEscalationIds.push(e.id));

    const [r1Dispatches] = await pool.query(
      "SELECT * FROM reminder_dispatches WHERE reminder_type = 'deadline_reminder_approaching' AND entity_id = ? AND recipient_user_id = ?",
      [commitmentIdR1, staffId]
    );
    const [r1Notifs] = await pool.query(
      "SELECT * FROM notifications WHERE notification_type = 'deadline_reminder_approaching' AND commitment_id = ? AND recipient_user_id = ?",
      [commitmentIdR1, staffId]
    );
    const [r2Dispatches] = await pool.query(
      "SELECT * FROM reminder_dispatches WHERE reminder_type = 'extension_review_reminder' AND entity_id = ?",
      [extensionId]
    );
    const [r3Dispatches] = await pool.query(
      "SELECT * FROM reminder_dispatches WHERE reminder_type = 'verification_reminder' AND entity_id = ?",
      [resolutionId]
    );

    record(
      'Concurrent scoped ticks: 1 acquires lock, E1 overdue + Level-1 created, R1/R2/R3 dispatched once, R1 stays active',
      (tick1.acquired !== tick2.acquired) &&
      cmAfter[0].status === 'overdue' &&
      cmR1After[0].status === 'active' &&
      escRows.length === 1 &&
      r1Dispatches.length === 1 &&
      r1Notifs.length === 1 &&
      r2Dispatches.length === 1 &&
      r3Dispatches.length === 1,
      `cmStatus=${cmAfter[0].status}, cmR1Status=${cmR1After[0].status}, esc=${escRows.length}, r1=${r1Dispatches.length}, r2=${r2Dispatches.length}, r3=${r3Dispatches.length}`
    );

    // Repeated tick must NOT duplicate R1/R2/R3/E1
    const tick3 = await SchedulerService.runSchedulerTick(pool, policy, auditScope);
    const [r1After] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM reminder_dispatches WHERE reminder_type = 'deadline_reminder_approaching' AND entity_id = ?",
      [commitmentIdR1]
    );
    const [r2After] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM reminder_dispatches WHERE reminder_type = 'extension_review_reminder' AND entity_id = ?",
      [extensionId]
    );
    const [r3After] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM reminder_dispatches WHERE reminder_type = 'verification_reminder' AND entity_id = ?",
      [resolutionId]
    );
    record(
      'Repeated scoped tick produces zero duplicate R1/R2/R3 dispatches',
      tick3.acquired === true && tick3.dispatchedReminders === 0 && Number(r1After[0].cnt) === 1 && Number(r2After[0].cnt) === 1 && Number(r3After[0].cnt) === 1,
      `dispatched=${tick3.dispatchedReminders}, r1=${r1After[0].cnt}, r2=${r2After[0].cnt}, r3=${r3After[0].cnt}`
    );

    // 5. Role Isolation on /api/escalations
    console.log('\n--- 3. ROLE ISOLATION ON /api/escalations ---');
    const stuToken = signToken({ userId: stuId });
    const staffToken = signToken({ userId: staffId });
    const hodToken = signToken({ userId: hodId });
    const newHodToken = signToken({ userId: newHodId });
    const hod2Token = signToken({ userId: hod2Id });
    const adminToken = signToken({ userId: adminId });

    const rStu = await req('/api/escalations', stuToken);
    const rStaff = await req('/api/escalations', staffToken);
    const rHod = await req('/api/escalations', hodToken);
    const rAdmin = await req('/api/escalations', adminToken);
    record(
      'Role isolation: Student=403, Staff=403, HOD=200, Admin=200',
      rStu.status === 403 && rStaff.status === 403 && rHod.status === 200 && rAdmin.status === 200,
      `stu=${rStu.status}, staff=${rStaff.status}, hod=${rHod.status}, admin=${rAdmin.status}`
    );

    // 6. E2 Second-Level Escalation, Ack Pause & No-HOD Fallback
    console.log('\n--- 4. E2 SECOND-LEVEL ESCALATION, ACK PAUSE & NO-HOD FALLBACK ---');
    const [cE2] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 E2 Ack Pause Test', 'Testing E2 ack pause in real MySQL.', 'Lab 23', 'high', 'in_progress')`,
      [complaintCodeE2, stuId, deptId]
    );
    const complaintIdE2 = cE2.insertId;
    createdComplaintIds.push(complaintIdE2);

    const [cmE2] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'E2 ack pause test', 'Ack pauses E2', ?, ?, 'active')`,
      [complaintIdE2, staffId, deptId, staffId, pastDeadline, pastDeadline]
    );
    const commitmentIdE2 = cmE2.insertId;
    createdCommitmentIds.push(commitmentIdE2);

    const [cNoHod] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 E2 Fallback Test', 'Testing E2 eligibility and no-HOD fallback in real MySQL.', 'Lab 24', 'high', 'in_progress')`,
      [complaintCodeNoHod, stuId, deptIdNoHod]
    );
    const complaintIdNoHod = cNoHod.insertId;
    createdComplaintIds.push(complaintIdNoHod);

    const [cmNoHod] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'E2 open escalation test', 'E2 escalates to admin', ?, ?, 'active')`,
      [complaintIdNoHod, staffId, deptIdNoHod, staffId, pastDeadline, pastDeadline]
    );
    const commitmentIdNoHod = cmNoHod.insertId;
    createdCommitmentIds.push(commitmentIdNoHod);

    const e2Scope = { commitmentIds: [commitmentIdE2, commitmentIdNoHod], extensionIds: [], resolutionIds: [] };
    await SchedulerService.runSchedulerTick(pool, policy, e2Scope);

    const [e1AckRows] = await pool.query('SELECT * FROM escalations WHERE commitment_id = ? AND escalation_level = 1', [commitmentIdE2]);
    const [e1NoHodRows] = await pool.query('SELECT * FROM escalations WHERE commitment_id = ? AND escalation_level = 1', [commitmentIdNoHod]);
    e1AckRows.forEach((e) => createdEscalationIds.push(e.id));
    e1NoHodRows.forEach((e) => createdEscalationIds.push(e.id));

    // Acknowledge cmE2's E1 and backdate both E1s past ESCALATION_LEVEL2_HOURS (25h)
    const ackResp = await req(`/api/escalations/${e1AckRows[0].id}/acknowledge`, hodToken, 'PATCH', {});
    const oldEscCreatedAt = formatToMysqlDateTime(new Date(Date.now() - 25 * 3600 * 1000));
    await pool.query('UPDATE escalations SET created_at = ? WHERE id IN (?)', [oldEscCreatedAt, [e1AckRows[0].id, e1NoHodRows[0].id]]);

    await SchedulerService.runSchedulerTick(pool, policy, e2Scope);
    await SchedulerService.runSchedulerTick(pool, policy, e2Scope); // repeat tick for deduplication

    const [e2FromAck] = await pool.query('SELECT * FROM escalations WHERE commitment_id = ? AND escalation_level = 2', [commitmentIdE2]);
    const [e2FromOpen] = await pool.query('SELECT * FROM escalations WHERE commitment_id = ? AND escalation_level = 2', [commitmentIdNoHod]);
    e2FromOpen.forEach((e) => createdEscalationIds.push(e.id));

    const [activeAdmins] = await pool.query(
      "SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id WHERE r.role_name = 'Administrator' AND u.is_active = 1"
    );
    const activeAdminIdSet = new Set(activeAdmins.map((a) => a.id));

    record(
      'E2: Ack pauses E2, open E1 >= 24h creates single E2 targeting active Admin, no-HOD E1 falls back to Admin',
      ackResp.status === 200 &&
      e2FromAck.length === 0 &&
      e2FromOpen.length === 1 &&
      activeAdminIdSet.has(e1NoHodRows[0].escalated_to) &&
      activeAdminIdSet.has(e2FromOpen[0].escalated_to),
      `ackStatus=${ackResp.status}, e2Ack=${e2FromAck.length}, e2Open=${e2FromOpen.length}, noHodTarget=${e1NoHodRows[0].escalated_to}, e2Target=${e2FromOpen[0]?.escalated_to}`
    );

    // Fulfilling cmNoHod resolves both open E1 and E2 and stops further escalations
    await CommitmentService.updateCommitmentStatus(
      commitmentIdNoHod,
      { status: 'fulfilled' },
      { id: staffId, role: 'Staff', department_id: deptId }
    );
    const [noHodOpenAfter] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM escalations WHERE commitment_id = ? AND status IN ('open', 'acknowledged')",
      [commitmentIdNoHod]
    );
    await SchedulerService.runSchedulerTick(pool, policy, e2Scope);
    const [noHodTotalAfter] = await pool.query('SELECT COUNT(*) AS cnt FROM escalations WHERE commitment_id = ?', [commitmentIdNoHod]);
    record(
      'Resolving commitment auto-resolves open E1 & E2 and stops further escalations',
      Number(noHodOpenAfter[0].cnt) === 0 && Number(noHodTotalAfter[0].cnt) === 2,
      `openAfter=${noHodOpenAfter[0].cnt}, totalAfter=${noHodTotalAfter[0].cnt}`
    );

    // 7. HOD Replacement & Former-HOD Access Restrictions
    console.log('\n--- 5. HOD REPLACEMENT & FORMER-HOD ACCESS ---');
    const targetEscId = escRows[0].id;
    const origEscalatedTo = escRows[0].escalated_to;
    const beforeRepHod = await req(`/api/escalations/${targetEscId}`, hodToken);
    await req(`/api/departments/${deptId}`, adminToken, 'PATCH', { department_head_id: newHodId });
    await req(`/api/users/${hodId}`, adminToken, 'PATCH', { department_id: null });

    const afterRepNewHod = await req(`/api/escalations/${targetEscId}`, newHodToken);
    const afterRepFormerHod = await req(`/api/escalations/${targetEscId}`, hodToken);
    const afterRepOtherHod = await req(`/api/escalations/${targetEscId}`, hod2Token);
    const afterRepAdmin = await req(`/api/escalations/${targetEscId}`, adminToken);
    const [[escPreserved]] = await pool.query('SELECT escalated_to FROM escalations WHERE id = ?', [targetEscId]);

    record(
      'HOD replacement: new HOD=200, former HOD=403, other dept HOD=403, Admin=200, historical escalated_to preserved',
      beforeRepHod.status === 200 &&
      afterRepNewHod.status === 200 &&
      afterRepFormerHod.status === 403 &&
      afterRepOtherHod.status === 403 &&
      afterRepAdmin.status === 200 &&
      escPreserved.escalated_to === origEscalatedTo,
      `before=${beforeRepHod.status}, newHod=${afterRepNewHod.status}, formerHod=${afterRepFormerHod.status}, otherHod=${afterRepOtherHod.status}, admin=${afterRepAdmin.status}`
    );

    // 8. Department Transfer Coverage
    console.log('\n--- 6. DEPARTMENT TRANSFER COVERAGE ---');
    const beforeTransferHod2 = await req(`/api/escalations/${targetEscId}`, hod2Token);
    await req(`/api/complaints/${complaintId1}/assign`, adminToken, 'POST', {
      assigned_to: staffDept2Id,
      department_id: deptId2
    });
    const afterTransferOldHod = await req(`/api/escalations/${targetEscId}`, newHodToken);
    const afterTransferNewHod = await req(`/api/escalations/${targetEscId}`, hod2Token);
    const [[escAfterTransfer]] = await pool.query('SELECT escalated_to, escalation_level FROM escalations WHERE id = ?', [targetEscId]);

    record(
      'Department transfer: old dept HOD loses access (403), new dept HOD gains access (200), history preserved',
      beforeTransferHod2.status === 403 &&
      afterTransferOldHod.status === 403 &&
      afterTransferNewHod.status === 200 &&
      escAfterTransfer.escalated_to === origEscalatedTo,
      `beforeHod2=${beforeTransferHod2.status}, afterOldHod=${afterTransferOldHod.status}, afterNewHod=${afterTransferNewHod.status}`
    );

    // 9. Staff Reassignment Notification Coverage
    console.log('\n--- 7. STAFF REASSIGNMENT NOTIFICATION COVERAGE ---');
    const [cReassign] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, 1, ?, 'T20 Staff Reassign Test', 'Testing staff reassignment notifications in real MySQL.', 'Lab 25', 'high', 'under_review')`,
      [complaintCodeReassign, stuId, deptId]
    );
    const complaintIdReassign = cReassign.insertId;
    createdComplaintIds.push(complaintIdReassign);

    await req(`/api/complaints/${complaintIdReassign}/assign`, adminToken, 'POST', {
      assigned_to: staffId,
      department_id: deptId
    });
    const [cmReassign] = await pool.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'Reassign overdue test', 'New staff notified once', ?, ?, 'active')`,
      [complaintIdReassign, staffId, deptId, staffId, pastDeadline, pastDeadline]
    );
    const commitmentIdReassign = cmReassign.insertId;
    createdCommitmentIds.push(commitmentIdReassign);

    const reassignScope = { commitmentIds: [commitmentIdReassign], extensionIds: [], resolutionIds: [] };
    await SchedulerService.runSchedulerTick(pool, policy, reassignScope);
    const [escReassignRows] = await pool.query('SELECT id FROM escalations WHERE commitment_id = ?', [commitmentIdReassign]);
    escReassignRows.forEach((e) => createdEscalationIds.push(e.id));

    await req(`/api/complaints/${complaintIdReassign}/assign`, newHodToken, 'POST', {
      assigned_to: staff2Id
    });
    await SchedulerService.runSchedulerTick(pool, policy, reassignScope);
    await SchedulerService.runSchedulerTick(pool, policy, reassignScope); // repeat tick must not duplicate

    const [[staff2AssignNotif]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE complaint_id = ? AND recipient_user_id = ? AND notification_type = 'complaint_assigned'",
      [complaintIdReassign, staff2Id]
    );
    const [[staff1OutNotif]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE complaint_id = ? AND recipient_user_id = ? AND notification_type = 'complaint_reassigned'",
      [complaintIdReassign, staffId]
    );
    const [[staff2OverdueNotif]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE commitment_id = ? AND recipient_user_id = ? AND notification_type = 'commitment_overdue'",
      [commitmentIdReassign, staff2Id]
    );
    const [[staff1OverdueNotif]] = await pool.query(
      "SELECT COUNT(*) AS cnt FROM notifications WHERE commitment_id = ? AND recipient_user_id = ? AND notification_type = 'commitment_overdue'",
      [commitmentIdReassign, staffId]
    );

    record(
      'Staff reassignment: new staff notified once for assignment & overdue commitment; former staff not duplicated',
      Number(staff2AssignNotif.cnt) === 1 &&
      Number(staff1OutNotif.cnt) === 1 &&
      Number(staff2OverdueNotif.cnt) === 1 &&
      Number(staff1OverdueNotif.cnt) === 1,
      `s2Assign=${staff2AssignNotif.cnt}, s1Out=${staff1OutNotif.cnt}, s2Overdue=${staff2OverdueNotif.cnt}, s1Overdue=${staff1OverdueNotif.cnt}`
    );

    // 10. Commitment Fulfilment Auto-Resolves Open Escalation (without closing complaint)
    console.log('\n--- 8. FULFILMENT AUTO-RESOLVES ESCALATION ---');
    await CommitmentService.updateCommitmentStatus(
      commitmentId1,
      { status: 'fulfilled' },
      { id: staffId, role: 'Staff', department_id: deptId }
    );
    const [escFinal] = await pool.query('SELECT status, resolved_at FROM escalations WHERE id = ?', [escRows[0].id]);
    const [compFinal] = await pool.query('SELECT status FROM complaints WHERE id = ?', [complaintId1]);
    record(
      'Fulfilling overdue commitment auto-resolves escalation without closing complaint',
      escFinal[0].status === 'resolved' && escFinal[0].resolved_at !== null && compFinal[0].status === 'in_progress',
      `escStatus=${escFinal[0].status}, complaintStatus=${compFinal[0].status}`
    );

  } finally {
    console.log('\n--- CLEANUP ---');
    try {
      await cleanupAuditFixtures(pool, {
        runTag,
        deptName,
        deptNames,
        complaintCodes,
        createdEscalationIds,
        createdExtensionIds,
        createdResolutionIds,
        createdCommitmentIds,
        createdComplaintIds,
        createdUserIds,
        createdDeptIds
      });
    } catch (cleanupErr) {
      console.error('Cleanup error (original audit result preserved):', cleanupErr.message);
    } finally {
      console.log('Cleanup summary:', {
        runTag,
        escalations: createdEscalationIds,
        extensions: createdExtensionIds,
        resolutions: createdResolutionIds,
        commitments: createdCommitmentIds,
        complaints: createdComplaintIds,
        users: createdUserIds,
        departments: createdDeptIds
      });
      const shutdown = createAuditShutdown({
        server,
        dbPool: pool,
        stopScheduler: () => SchedulerService.stopScheduler()
      });
      await shutdown();
    }
  }

  const failed = results.filter((r) => !r.passed);
  console.log(`\nAUDIT SUMMARY: ${results.length - failed.length}/${results.length} PASSED`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
