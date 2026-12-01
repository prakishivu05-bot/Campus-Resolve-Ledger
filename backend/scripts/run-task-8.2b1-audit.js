import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { ResolutionService } from '../src/services/resolution.service.js';

async function runTask82B1Audit() {
  console.log('=== Task 8.2B.1 — Real MySQL Verification Concurrency & Transaction Integrity Audit ===\n');

  // Verify connection as crl_app
  const [dbInfo] = await pool.query('SELECT CURRENT_USER() as cur_user, DATABASE() as cur_db, VERSION() as ver;');
  console.log('[Audit Preflight] Connected as:', dbInfo[0].cur_user);
  console.log('[Audit Preflight] Database:', dbInfo[0].cur_db);
  console.log('[Audit Preflight] MySQL Version:', dbInfo[0].ver);

  // Start real Express server
  let server;
  let baseUrl;
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      console.log(`[Audit Server] Express server running at: ${baseUrl}`);
      resolve();
    });
  });

  const auditReport = {
    checks: [],
    createdIds: {
      departments: [],
      users: [],
      complaints: [],
      assignments: [],
      commitments: [],
      resolutions: [],
      verifications: [],
      history: [],
      auditLogs: []
    }
  };

  function recordCheck(name, passed, details = '') {
    auditReport.checks.push({ name, passed, details });
    const statusMark = passed ? '✔ PASS' : '✖ FAIL';
    console.log(`  [${statusMark}] ${name} ${details ? '(' + details + ')' : ''}`);
    if (!passed) {
      console.error(`    FAILED DETAILS:`, details);
    }
  }

  const timestamp = Date.now();

  try {
    // -------------------------------------------------------------------------
    // 1. SETUP FIXTURES IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Setting up Concurrency Audit Fixtures in Real MySQL ---');

    const [roles] = await pool.query('SELECT id, role_name FROM roles;');
    const roleMap = Object.fromEntries(roles.map((r) => [r.role_name, r.id]));

    // Create test department
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for 8.2B.1 audit', 1)`,
      [`Audit 8.2B1 Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Create test users
    async function createTestUser(name, email, roleName, dId) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'dummy_hash_for_82b1_audit', ?, ?, 1)`,
        [name, email, roleMap[roleName], dId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, role: roleName, roleName, email, department_id: dId };
    }

    const studentOwner = await createTestUser(`Student Concurrency ${timestamp}`, `student_conc_${timestamp}@audit.test`, 'Student', deptId);
    const staffUser = await createTestUser(`Staff Concurrency ${timestamp}`, `staff_conc_${timestamp}@audit.test`, 'Staff', deptId);
    const hodUser = await createTestUser(`HOD Concurrency ${timestamp}`, `hod_conc_${timestamp}@audit.test`, 'Department Head', deptId);

    const tokenOwner = signToken({ userId: studentOwner.id, roleName: 'Student' });
    const tokenStaff = signToken({ userId: staffUser.id, roleName: 'Staff' });

    // Helper to create complaint and submitted resolution
    async function createComplaintAndResolution(codeSuffix) {
      const [cRes] = await pool.query(
        `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
         VALUES (?, ?, ?, ?, 'Concurrency Test Complaint', 'Testing simultaneous requests in real MySQL', 'Lab 303', 'medium', 'awaiting_verification')`,
        [`AUD-82B1-${codeSuffix}-${timestamp}`, studentOwner.id, categoryId, deptId]
      );
      const cId = cRes.insertId;
      auditReport.createdIds.complaints.push(cId);

      const [aRes] = await pool.query(
        `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assigned_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [cId, staffUser.id, hodUser.id, deptId]
      );
      auditReport.createdIds.assignments.push(aRes.insertId);

      const [rRes] = await pool.query(
        `INSERT INTO resolutions (complaint_id, commitment_id, submitted_by, resolution_description, status, submitted_at)
         VALUES (?, NULL, ?, 'Work completed and ready for concurrency verification.', 'submitted', CURRENT_TIMESTAMP)`,
        [cId, staffUser.id]
      );
      const rId = rRes.insertId;
      auditReport.createdIds.resolutions.push(rId);

      return { complaintId: cId, resolutionId: rId };
    }

    // -------------------------------------------------------------------------
    // 2. SCENARIO A — TWO SIMULTANEOUS ACCEPTANCES
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Scenario A: Two Simultaneous Acceptances ---');
    const { complaintId: cmpA, resolutionId: resA } = await createComplaintAndResolution('ACC-ACC');

    // Fire two simultaneous HTTP POST requests for the same resolution
    const [accRes1, accRes2] = await Promise.all([
      fetch(`${baseUrl}/api/resolutions/${resA}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'accepted', remarks: 'Acceptance request 1' })
      }),
      fetch(`${baseUrl}/api/resolutions/${resA}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'accepted', remarks: 'Acceptance request 2' })
      })
    ]);

    const statusesA = [accRes1.status, accRes2.status].sort();
    const dAcc1 = await accRes1.json();
    const dAcc2 = await accRes2.json();

    recordCheck(
      'Two simultaneous acceptances: exactly one returns HTTP 200, other rejected with HTTP 400',
      statusesA[0] === 200 && statusesA[1] === 400,
      `statuses=[${accRes1.status}, ${accRes2.status}]`
    );

    // MySQL Assertions for Scenario A
    const [verRowsA] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resA]);
    verRowsA.forEach((v) => auditReport.createdIds.verifications.push(v.id));
    recordCheck('Scenario A: Exactly one verification record persisted in MySQL', verRowsA.length === 1 && verRowsA[0].verification_status === 'accepted');

    const [resDbA] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resA]);
    recordCheck('Scenario A: Resolution status is accepted in MySQL', resDbA[0]?.status === 'accepted');

    const [cmpDbA] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpA]);
    recordCheck('Scenario A: Complaint status is closed with closed_at populated', cmpDbA[0]?.status === 'closed' && cmpDbA[0]?.closed_at !== null);

    const [histA] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpA]);
    histA.forEach((h) => auditReport.createdIds.history.push(h.id));
    recordCheck('Scenario A: Complaint status history has exactly 1 closure row', histA.length === 1 && histA[0].new_status === 'closed');

    const [auditA] = await pool.query('SELECT * FROM audit_logs WHERE (entity_type = "resolution" AND entity_id = ?) OR (entity_type = "complaint" AND entity_id = ?)', [resA, cmpA]);
    auditA.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));
    recordCheck('Scenario A: Audit logs have exactly 2 entries (resolution_accepted, complaint_closed)', auditA.length === 2);

    // -------------------------------------------------------------------------
    // 3. SCENARIO B — TWO SIMULTANEOUS DISPUTES
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Scenario B: Two Simultaneous Disputes ---');
    const { complaintId: cmpB, resolutionId: resB } = await createComplaintAndResolution('DISP-DISP');

    const [dispRes1, dispRes2] = await Promise.all([
      fetch(`${baseUrl}/api/resolutions/${resB}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'disputed', remarks: 'First dispute request: unit is vibrating excessively.' })
      }),
      fetch(`${baseUrl}/api/resolutions/${resB}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'disputed', remarks: 'Second dispute request: unit is still not repaired.' })
      })
    ]);

    const statusesB = [dispRes1.status, dispRes2.status].sort();
    recordCheck(
      'Two simultaneous disputes: exactly one returns HTTP 200, other rejected with HTTP 400',
      statusesB[0] === 200 && statusesB[1] === 400,
      `statuses=[${dispRes1.status}, ${dispRes2.status}]`
    );

    // MySQL Assertions for Scenario B
    const [verRowsB] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resB]);
    verRowsB.forEach((v) => auditReport.createdIds.verifications.push(v.id));
    recordCheck('Scenario B: Exactly one verification record persisted in MySQL', verRowsB.length === 1 && verRowsB[0].verification_status === 'disputed');

    const [resDbB] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resB]);
    recordCheck('Scenario B: Resolution status is disputed in MySQL', resDbB[0]?.status === 'disputed');

    const [cmpDbB] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpB]);
    recordCheck('Scenario B: Complaint status is reopened with closed_at NULL', cmpDbB[0]?.status === 'reopened' && cmpDbB[0]?.closed_at === null);

    const [histB] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpB]);
    histB.forEach((h) => auditReport.createdIds.history.push(h.id));
    recordCheck('Scenario B: Complaint status history has exactly 1 reopening row', histB.length === 1 && histB[0].new_status === 'reopened');

    const [auditB] = await pool.query('SELECT * FROM audit_logs WHERE entity_type = "resolution" AND entity_id = ?', [resB]);
    auditB.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));
    recordCheck('Scenario B: Audit logs have exactly 1 resolution_disputed entry', auditB.length === 1 && auditB[0].action === 'resolution_disputed');

    // -------------------------------------------------------------------------
    // 4. SCENARIO C — ACCEPTANCE VERSUS DISPUTE RACE
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Scenario C: Acceptance Versus Dispute Race ---');
    const { complaintId: cmpC, resolutionId: resC } = await createComplaintAndResolution('ACC-DISP');

    const [raceRes1, raceRes2] = await Promise.all([
      fetch(`${baseUrl}/api/resolutions/${resC}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'accepted', remarks: 'Race accept request' })
      }),
      fetch(`${baseUrl}/api/resolutions/${resC}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
        body: JSON.stringify({ decision: 'disputed', remarks: 'Race dispute request: equipment calibration is completely off.' })
      })
    ]);

    const statusesC = [raceRes1.status, raceRes2.status].sort();
    recordCheck(
      'Acceptance vs Dispute race: exactly one succeeds (HTTP 200), loser rejected with HTTP 400',
      statusesC[0] === 200 && statusesC[1] === 400,
      `statuses=[${raceRes1.status}, ${raceRes2.status}]`
    );

    // MySQL Assertions for Scenario C
    const [resDbC] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resC]);
    const [cmpDbC] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpC]);
    const [verRowsC] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resC]);
    verRowsC.forEach((v) => auditReport.createdIds.verifications.push(v.id));

    const winnerStatus = resDbC[0]?.status;
    const isWinnerConsistent =
      (winnerStatus === 'accepted' && cmpDbC[0]?.status === 'closed' && verRowsC.length === 1 && verRowsC[0]?.verification_status === 'accepted') ||
      (winnerStatus === 'disputed' && cmpDbC[0]?.status === 'reopened' && verRowsC.length === 1 && verRowsC[0]?.verification_status === 'disputed');

    recordCheck(
      'Scenario C: Winner is 100% consistent across resolution, complaint, and verification tables (no mixed state)',
      isWinnerConsistent,
      `winner=${winnerStatus}, complaint_status=${cmpDbC[0]?.status}`
    );

    // -------------------------------------------------------------------------
    // 5. SCENARIO D — REPEATED REQUEST AFTER COMPLETION
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Scenario D: Repeated Requests After Completion ---');

    // Retry verification after acceptance (on resA)
    const retryAcc1 = await fetch(`${baseUrl}/api/resolutions/${resA}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'accepted', remarks: 'Retrying acceptance on completed resolution' })
    });
    const retryAcc2 = await fetch(`${baseUrl}/api/resolutions/${resA}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'disputed', remarks: 'Retrying dispute on accepted resolution should fail.' })
    });
    recordCheck('Retry after acceptance is rejected (HTTP 400)', retryAcc1.status === 400 && retryAcc2.status === 400);

    // Retry verification after dispute (on resB)
    const retryDisp1 = await fetch(`${baseUrl}/api/resolutions/${resB}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'disputed', remarks: 'Retrying dispute on completed resolution.' })
    });
    const retryDisp2 = await fetch(`${baseUrl}/api/resolutions/${resB}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'accepted' })
    });
    recordCheck('Retry after dispute is rejected (HTTP 400)', retryDisp1.status === 400 && retryDisp2.status === 400);

    // -------------------------------------------------------------------------
    // 6. TASK 3 — PROVE ROLLBACK AFTER PARTIAL DATABASE WRITES IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Task 3: Transaction Rollback After Partial Database Writes in Real MySQL ---');
    const { complaintId: cmpRollback, resolutionId: resRollback } = await createComplaintAndResolution('PARTIAL-WRITE-ROLLBACK');

    // Create a real MySQL connection wrapper that executes real queries,
    // BUT intercepts the query AFTER `UPDATE resolutions` has written to MySQL,
    // and forces a SQL error, triggering connection.rollback().
    const realConnection = await pool.getConnection();

    let writeOccurred = false;
    let rollbackExecuted = false;

    const testFailureConnection = {
      beginTransaction: async () => realConnection.beginTransaction(),
      commit: async () => realConnection.commit(),
      rollback: async () => {
        rollbackExecuted = true;
        return realConnection.rollback();
      },
      release: () => realConnection.release(),
      query: async (sql, params) => {
        // First write query in verifyResolution is: UPDATE resolutions SET status = ...
        if (sql.includes('UPDATE resolutions')) {
          // Execute the REAL write in MySQL InnoDB!
          const writeRes = await realConnection.query(sql, params);
          writeOccurred = true;

          // Verify row is temporarily updated inside the live transaction
          const [uncommittedCheck] = await realConnection.query('SELECT status FROM resolutions WHERE id = ?', [resRollback]);
          console.log(`    [Partial Write Proof] Row updated inside live transaction: status = '${uncommittedCheck[0]?.status}'`);

          return writeRes;
        }

        // Second write query is: INSERT INTO resolution_verifications
        // Force database write failure HERE!
        if (sql.includes('INSERT INTO resolution_verifications')) {
          console.log(`    [Forced Failure] Forcing database error AFTER UPDATE resolutions has written!`);
          // Force an actual MySQL syntax/table error in the database transaction
          await realConnection.query('SELECT * FROM __forced_test_failure_table_does_not_exist__');
        }

        return realConnection.query(sql, params);
      }
    };

    const testPool = {
      getConnection: async () => testFailureConnection
    };

    let serviceFailed = false;
    try {
      await ResolutionService.verifyResolution(
        resRollback,
        { decision: 'accepted', remarks: 'Rollback test acceptance' },
        studentOwner,
        '127.0.0.1',
        testPool
      );
    } catch (err) {
      serviceFailed = true;
    }

    // Now inspect real MySQL state using clean pool.query (outside the rolled-back connection)
    const [resRollbackDb] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resRollback]);
    const [cmpRollbackDb] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpRollback]);
    const [verRollbackDb] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resRollback]);
    const [histRollbackDb] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpRollback]);
    const [auditRollbackDb] = await pool.query('SELECT * FROM audit_logs WHERE entity_id = ?', [resRollback]);

    recordCheck(
      'Database write occurred in live transaction and rollback was executed',
      writeOccurred && rollbackExecuted && serviceFailed
    );
    recordCheck(
      'Resolution status restored to "submitted" after partial-write rollback in real MySQL',
      resRollbackDb[0]?.status === 'submitted',
      `restored_status=${resRollbackDb[0]?.status}`
    );
    recordCheck(
      'Complaint status remains "awaiting_verification" with closed_at NULL',
      cmpRollbackDb[0]?.status === 'awaiting_verification' && cmpRollbackDb[0]?.closed_at === null,
      `cmp_status=${cmpRollbackDb[0]?.status}`
    );
    recordCheck(
      'Zero verification records persisted (verifications count = 0)',
      verRollbackDb.length === 0,
      `count=${verRollbackDb.length}`
    );
    recordCheck(
      'Zero status history records written for rolled-back complaint (history count = 0)',
      histRollbackDb.length === 0,
      `count=${histRollbackDb.length}`
    );
    recordCheck(
      'Zero audit log entries written for rolled-back resolution (audit count = 0)',
      auditRollbackDb.length === 0,
      `count=${auditRollbackDb.length}`
    );

    // -------------------------------------------------------------------------
    // 7. TASK 5 — PRIVACY REVIEW VERIFICATION IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Task 5: Privacy Review Verification in Real MySQL ---');

    // Student queries resolution history
    const resHistStudent = await fetch(`${baseUrl}/api/complaints/${cmpA}/resolutions`, {
      headers: { Authorization: `Bearer ${tokenOwner}` }
    });
    const dHistStudent = await resHistStudent.json();
    const studentSubmitter = dHistStudent.data.resolutions[0]?.submitted_by;

    recordCheck(
      'Student-facing history excludes submitter email',
      studentSubmitter && studentSubmitter.id && studentSubmitter.full_name && studentSubmitter.email === undefined,
      `has_email=${'email' in (studentSubmitter || {})}`
    );

    // Student queries single resolution detail
    const resDetailStudent = await fetch(`${baseUrl}/api/resolutions/${resA}`, {
      headers: { Authorization: `Bearer ${tokenOwner}` }
    });
    const dDetailStudent = await resDetailStudent.json();
    const studentDetailSubmitter = dDetailStudent.data.resolution?.submitted_by;

    recordCheck(
      'Student-facing detail excludes submitter email',
      studentDetailSubmitter && studentDetailSubmitter.id && studentDetailSubmitter.full_name && studentDetailSubmitter.email === undefined,
      `has_email=${'email' in (studentDetailSubmitter || {})}`
    );

    // Staff queries single resolution detail (staff should have email for accountability)
    const resDetailStaff = await fetch(`${baseUrl}/api/resolutions/${resA}`, {
      headers: { Authorization: `Bearer ${tokenStaff}` }
    });
    const dDetailStaff = await resDetailStaff.json();
    const staffDetailSubmitter = dDetailStaff.data.resolution?.submitted_by;

    recordCheck(
      'Staff-facing detail includes submitter email for internal accountability',
      staffDetailSubmitter && staffDetailSubmitter.email !== undefined,
      `email=${staffDetailSubmitter?.email}`
    );

    // Verify storage_path is not exposed anywhere
    const evidenceList = dDetailStudent.data.resolution?.evidence || [];
    const hasStoragePath = evidenceList.some((e) => 'storage_path' in e);
    recordCheck('No internal storage_path exposed in evidence metadata', !hasStoragePath);

  } finally {
    // -------------------------------------------------------------------------
    // 8. CLEANUP OF AUDIT TEST RECORDS IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Cleaning Up Audit Test Records in Real MySQL ---');

    try {
      if (auditReport.createdIds.auditLogs.length > 0) {
        await pool.query('DELETE FROM audit_logs WHERE id IN (?)', [auditReport.createdIds.auditLogs]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.history.length > 0) {
        await pool.query('DELETE FROM complaint_status_history WHERE id IN (?)', [auditReport.createdIds.history]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.verifications.length > 0) {
        await pool.query('DELETE FROM resolution_verifications WHERE id IN (?)', [auditReport.createdIds.verifications]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.resolutions.length > 0) {
        await pool.query('DELETE FROM resolutions WHERE id IN (?)', [auditReport.createdIds.resolutions]);
      }
      if (auditReport.createdIds.complaints.length > 0) {
        await pool.query('DELETE FROM resolutions WHERE complaint_id IN (?)', [auditReport.createdIds.complaints]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.commitments.length > 0) {
        await pool.query('DELETE FROM commitments WHERE id IN (?)', [auditReport.createdIds.commitments]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.assignments.length > 0) {
        await pool.query('DELETE FROM complaint_assignments WHERE id IN (?)', [auditReport.createdIds.assignments]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.complaints.length > 0) {
        await pool.query('DELETE FROM complaints WHERE id IN (?)', [auditReport.createdIds.complaints]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.users.length > 0) {
        await pool.query('DELETE FROM users WHERE id IN (?)', [auditReport.createdIds.users]);
      }
    } catch {}
    try {
      if (auditReport.createdIds.departments.length > 0) {
        await pool.query('DELETE FROM departments WHERE id IN (?)', [auditReport.createdIds.departments]);
      }
    } catch {}

    console.log('[Cleanup Complete] All Task 8.2B.1 audit records safely removed.');

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }

  // Summary
  const allPassed = auditReport.checks.every((c) => c.passed);
  console.log(`\n======================================================`);
  console.log(`Audit Summary: ${auditReport.checks.filter((c) => c.passed).length} / ${auditReport.checks.length} checks PASSED.`);
  console.log(`Overall Result: ${allPassed ? 'SUCCESS - ALL TASK 8.2B.1 CONCURRENCY & INTEGRITY CHECKS PASSED' : 'FAILURE'}`);
  console.log(`======================================================\n`);

  if (!allPassed) {
    process.exit(1);
  }
}

runTask82B1Audit().catch((err) => {
  console.error('[Task 8.2B.1 Audit Error]', err);
  process.exit(1);
});
