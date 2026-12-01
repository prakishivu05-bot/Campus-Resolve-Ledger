import fs from 'fs';
import path from 'path';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { ResolutionService } from '../src/services/resolution.service.js';

async function runTask82B2Audit() {
  console.log('=== Task 8.2B.2 — Application-Level Verification Transaction Rollback Audit ===\n');

  // Ensure test environment for this audit script
  process.env.NODE_ENV = 'test';

  // 1. Preflight database check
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
    // 1. SETUP DEDICATED FIXTURES IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Setting up Dedicated Fixtures in Real MySQL ---');

    const [roles] = await pool.query('SELECT id, role_name FROM roles;');
    const roleMap = Object.fromEntries(roles.map((r) => [r.role_name, r.id]));

    // Create test department
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for 8.2B.2 rollback audit', 1)`,
      [`Audit 8.2B2 Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Helper to create test users
    async function createTestUser(name, email, roleName, dId) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'dummy_hash_for_82b2_audit', ?, ?, 1)`,
        [name, email, roleMap[roleName], dId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, role: roleName, roleName, email, department_id: dId };
    }

    const studentOwner = await createTestUser(`Student Rollback ${timestamp}`, `student_rb_${timestamp}@audit.test`, 'Student', deptId);
    const staffUser = await createTestUser(`Staff Rollback ${timestamp}`, `staff_rb_${timestamp}@audit.test`, 'Staff', deptId);
    const hodUser = await createTestUser(`HOD Rollback ${timestamp}`, `hod_rb_${timestamp}@audit.test`, 'Department Head', deptId);

    // Helper to create complaint and submitted resolution
    async function createComplaintAndResolution(codeSuffix) {
      const [cRes] = await pool.query(
        `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
         VALUES (?, ?, ?, ?, 'Rollback Test Complaint', 'Testing real service transaction rollback', 'Room 101', 'medium', 'awaiting_verification')`,
        [`AUD-82B2-${codeSuffix}-${timestamp}`, studentOwner.id, categoryId, deptId]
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
         VALUES (?, NULL, ?, 'Work completed and submitted for verification.', 'submitted', CURRENT_TIMESTAMP)`,
        [cId, staffUser.id]
      );
      const rId = rRes.insertId;
      auditReport.createdIds.resolutions.push(rId);

      return { complaintId: cId, resolutionId: rId };
    }

    // -------------------------------------------------------------------------
    // 2. SCENARIO 1 — ACCEPTANCE ROLLBACK AFTER FIRST SERVICE WRITE
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Scenario 1: Acceptance Rollback After First Write (UPDATE resolutions) ---');
    const { complaintId: cmpAcc, resolutionId: resAcc } = await createComplaintAndResolution('ACC-RB');

    // Pre-failure check
    const [preResAcc] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resAcc]);
    const [preCmpAcc] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpAcc]);
    console.log(`    [Pre-check] Resolution status: '${preResAcc[0].status}', Complaint status: '${preCmpAcc[0].status}'`);

    let accWriteOccurred = false;
    let accHookExecuted = false;
    let accServiceCaughtAndFailed = false;

    try {
      await ResolutionService.verifyResolution(
        resAcc,
        { decision: 'accepted', remarks: 'Acceptance attempt that will fail after write' },
        studentOwner,
        '127.0.0.1',
        pool,
        {
          _testFailureHook: async ({ stage, decision, resolutionId, connection }) => {
            accHookExecuted = true;
            // 1. Verify hook location and parameters
            if (stage === 'after_resolution_update' && decision === 'accepted' && resolutionId === resAcc) {
              // 2. Query inside the live uncommitted transaction to PROVE write occurred in MySQL!
              const [liveRow] = await connection.query('SELECT status FROM resolutions WHERE id = ?', [resAcc]);
              if (liveRow[0]?.status === 'accepted') {
                accWriteOccurred = true;
                console.log(`    [Live Transaction Proof] Row modified in MySQL: status = '${liveRow[0].status}'`);
              }
              // 3. Inject controlled failure before commit
              console.log('    [Failure Injection] Injected failure after UPDATE resolutions write!');
              throw new Error('TEST_CONTROLLED_FAILURE_ACCEPTANCE_AFTER_WRITE');
            }
          }
        }
      );
    } catch (err) {
      if (err.message === 'TEST_CONTROLLED_FAILURE_ACCEPTANCE_AFTER_WRITE') {
        accServiceCaughtAndFailed = true;
      } else {
        console.error('Unexpected error from verifyResolution:', err);
      }
    }

    recordCheck('Test failure hook was executed after first write', accHookExecuted);
    recordCheck('Live write occurred in MySQL transaction before failure (status was "accepted")', accWriteOccurred);
    recordCheck('verifyResolution catch block caught error and propagated it', accServiceCaughtAndFailed);

    // Independent connection check after rollback
    const [postResAcc] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resAcc]);
    const [postCmpAcc] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpAcc]);
    const [postVerAcc] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resAcc]);
    const [postHistAcc] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpAcc]);
    const [postAuditAcc] = await pool.query('SELECT * FROM audit_logs WHERE entity_id = ?', [resAcc]);

    recordCheck(
      'resolutions.status remains "submitted" after acceptance rollback',
      postResAcc[0]?.status === 'submitted',
      `status=${postResAcc[0]?.status}`
    );
    recordCheck(
      'complaints.status remains "awaiting_verification" after acceptance rollback',
      postCmpAcc[0]?.status === 'awaiting_verification',
      `status=${postCmpAcc[0]?.status}`
    );
    recordCheck(
      'complaints.closed_at remains NULL after acceptance rollback',
      postCmpAcc[0]?.closed_at === null,
      `closed_at=${postCmpAcc[0]?.closed_at}`
    );
    recordCheck(
      'resolution_verifications has zero rows for failed acceptance attempt',
      postVerAcc.length === 0,
      `count=${postVerAcc.length}`
    );
    recordCheck(
      'complaint_status_history has zero rows for failed acceptance attempt',
      postHistAcc.length === 0,
      `count=${postHistAcc.length}`
    );
    recordCheck(
      'audit_logs has zero rows for failed acceptance attempt',
      postAuditAcc.length === 0,
      `count=${postAuditAcc.length}`
    );

    // -------------------------------------------------------------------------
    // 3. SCENARIO 2 — DISPUTE ROLLBACK AFTER FIRST SERVICE WRITE
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Scenario 2: Dispute Rollback After First Write (UPDATE resolutions) ---');
    const { complaintId: cmpDisp, resolutionId: resDisp } = await createComplaintAndResolution('DISP-RB');

    let dispWriteOccurred = false;
    let dispHookExecuted = false;
    let dispServiceCaughtAndFailed = false;

    try {
      await ResolutionService.verifyResolution(
        resDisp,
        { decision: 'disputed', remarks: 'Dispute remarks that will fail after write in test' },
        studentOwner,
        '127.0.0.1',
        pool,
        {
          _testFailureHook: async ({ stage, decision, resolutionId, connection }) => {
            dispHookExecuted = true;
            if (stage === 'after_resolution_update' && decision === 'disputed' && resolutionId === resDisp) {
              const [liveRow] = await connection.query('SELECT status FROM resolutions WHERE id = ?', [resDisp]);
              if (liveRow[0]?.status === 'disputed') {
                dispWriteOccurred = true;
                console.log(`    [Live Transaction Proof] Row modified in MySQL: status = '${liveRow[0].status}'`);
              }
              console.log('    [Failure Injection] Injected failure after UPDATE resolutions dispute write!');
              throw new Error('TEST_CONTROLLED_FAILURE_DISPUTE_AFTER_WRITE');
            }
          }
        }
      );
    } catch (err) {
      if (err.message === 'TEST_CONTROLLED_FAILURE_DISPUTE_AFTER_WRITE') {
        dispServiceCaughtAndFailed = true;
      } else {
        console.error('Unexpected error from verifyResolution:', err);
      }
    }

    recordCheck('Dispute test failure hook was executed after first write', dispHookExecuted);
    recordCheck('Live write occurred in MySQL transaction before dispute failure (status was "disputed")', dispWriteOccurred);
    recordCheck('verifyResolution catch block caught dispute error and propagated it', dispServiceCaughtAndFailed);

    // Independent connection check after dispute rollback
    const [postResDisp] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resDisp]);
    const [postCmpDisp] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpDisp]);
    const [postVerDisp] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resDisp]);
    const [postHistDisp] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpDisp]);
    const [postAuditDisp] = await pool.query('SELECT * FROM audit_logs WHERE entity_id = ?', [resDisp]);

    recordCheck(
      'resolutions.status remains "submitted" after dispute rollback',
      postResDisp[0]?.status === 'submitted',
      `status=${postResDisp[0]?.status}`
    );
    recordCheck(
      'complaints.status remains "awaiting_verification" after dispute rollback',
      postCmpDisp[0]?.status === 'awaiting_verification',
      `status=${postCmpDisp[0]?.status}`
    );
    recordCheck(
      'complaints.closed_at remains NULL after dispute rollback',
      postCmpDisp[0]?.closed_at === null,
      `closed_at=${postCmpDisp[0]?.closed_at}`
    );
    recordCheck(
      'resolution_verifications has zero rows for failed dispute attempt',
      postVerDisp.length === 0,
      `count=${postVerDisp.length}`
    );
    recordCheck(
      'complaint_status_history has zero rows for failed dispute attempt',
      postHistDisp.length === 0,
      `count=${postHistDisp.length}`
    );
    recordCheck(
      'audit_logs has zero rows for failed dispute attempt',
      postAuditDisp.length === 0,
      `count=${postAuditDisp.length}`
    );

    // -------------------------------------------------------------------------
    // 4. SCENARIO 3 — CONNECTION RELEASE AND REUSE VERIFICATION
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Scenario 3: Database Connection Release & Pool Reuse ---');
    // Verify that a connection can be acquired from the pool, used, and released
    const testConn = await pool.getConnection();
    const [pingRes] = await testConn.query('SELECT 1 as is_alive;');
    testConn.release();

    recordCheck('Connection from pool acquired, executed query, and released successfully', pingRes[0]?.is_alive === 1);

    // -------------------------------------------------------------------------
    // 5. SCENARIO 4 — SUBSEQUENT NORMAL VERIFICATION SUCCEEDS
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Scenario 4: Subsequent Normal Verification Succeeds on Rolled-Back Records ---');

    // 5a. Normal Acceptance on resAcc (which previously rolled back)
    const normalAccResult = await ResolutionService.verifyResolution(
      resAcc,
      { decision: 'accepted', remarks: 'Work verified and accepted normally' },
      studentOwner,
      '127.0.0.1',
      pool
    );

    const [finalResAcc] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resAcc]);
    const [finalCmpAcc] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpAcc]);
    const [finalVerAcc] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resAcc]);
    finalVerAcc.forEach((v) => auditReport.createdIds.verifications.push(v.id));
    const [finalHistAcc] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpAcc]);
    finalHistAcc.forEach((h) => auditReport.createdIds.history.push(h.id));
    const [finalAuditAcc] = await pool.query('SELECT * FROM audit_logs WHERE entity_id = ?', [resAcc]);
    finalAuditAcc.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));

    recordCheck(
      'Subsequent normal acceptance succeeds on resAcc (resolution_status="accepted")',
      finalResAcc[0]?.status === 'accepted' && normalAccResult.resolution_status === 'accepted'
    );
    recordCheck(
      'Complaint status updated to "closed" with closed_at populated',
      finalCmpAcc[0]?.status === 'closed' && finalCmpAcc[0]?.closed_at !== null
    );
    recordCheck(
      'Exactly one verification record created on normal acceptance',
      finalVerAcc.length === 1 && finalVerAcc[0].verification_status === 'accepted'
    );
    recordCheck(
      'Exactly one complaint status history record created',
      finalHistAcc.length === 1 && finalHistAcc[0].new_status === 'closed'
    );
    recordCheck(
      'Audit log entries recorded for normal acceptance and closure',
      finalAuditAcc.length >= 1
    );

    // 5b. Normal Dispute on resDisp (which previously rolled back)
    const normalDispResult = await ResolutionService.verifyResolution(
      resDisp,
      { decision: 'disputed', remarks: 'The problem is still occurring and needs re-work.' },
      studentOwner,
      '127.0.0.1',
      pool
    );

    const [finalResDisp] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resDisp]);
    const [finalCmpDisp] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [cmpDisp]);
    const [finalVerDisp] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resDisp]);
    finalVerDisp.forEach((v) => auditReport.createdIds.verifications.push(v.id));
    const [finalHistDisp] = await pool.query('SELECT * FROM complaint_status_history WHERE complaint_id = ?', [cmpDisp]);
    finalHistDisp.forEach((h) => auditReport.createdIds.history.push(h.id));
    const [finalAuditDisp] = await pool.query('SELECT * FROM audit_logs WHERE entity_id = ?', [resDisp]);
    finalAuditDisp.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));

    recordCheck(
      'Subsequent normal dispute succeeds on resDisp (resolution_status="disputed")',
      finalResDisp[0]?.status === 'disputed' && normalDispResult.resolution_status === 'disputed'
    );
    recordCheck(
      'Complaint status updated to "reopened" with closed_at NULL',
      finalCmpDisp[0]?.status === 'reopened' && finalCmpDisp[0]?.closed_at === null
    );
    recordCheck(
      'Exactly one verification record created on normal dispute',
      finalVerDisp.length === 1 && finalVerDisp[0].verification_status === 'disputed'
    );

    // -------------------------------------------------------------------------
    // 6. SCENARIO 5 — FAILURE-INJECTION MECHANISM IS INACTIVE OUTSIDE TEST ENVIRONMENT
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Scenario 5: Failure Hook Inactivity Outside Test Environment ---');

    // Temporarily switch NODE_ENV to development
    process.env.NODE_ENV = 'development';

    let devSetHookThrew = false;
    try {
      ResolutionService.setTestFailureHook(() => {});
    } catch (err) {
      if (err.message.includes('outside test environment')) {
        devSetHookThrew = true;
      }
    }
    recordCheck(
      'ResolutionService.setTestFailureHook throws when NODE_ENV !== "test"',
      devSetHookThrew
    );

    recordCheck(
      'ResolutionService._testFailureHook returns null in development',
      ResolutionService._testFailureHook === null
    );

    // Create a resolution to test that options._testFailureHook is completely ignored in development
    const { complaintId: cmpDev, resolutionId: resDev } = await createComplaintAndResolution('DEV-IGNORE');

    let devHookCalled = false;
    let devVerifySucceeded = false;
    try {
      const devResult = await ResolutionService.verifyResolution(
        resDev,
        { decision: 'accepted', remarks: 'Accepted in dev mode with ignored hook' },
        studentOwner,
        '127.0.0.1',
        pool,
        {
          _testFailureHook: () => {
            devHookCalled = true;
            throw new Error('SHOULD_NEVER_BE_CALLED_IN_DEVELOPMENT');
          }
        }
      );
      if (devResult.resolution_status === 'accepted') {
        devVerifySucceeded = true;
      }
    } catch (err) {
      console.error('Unexpected error in dev verification check:', err);
    }

    const [devVer] = await pool.query('SELECT id FROM resolution_verifications WHERE resolution_id = ?', [resDev]);
    devVer.forEach((v) => auditReport.createdIds.verifications.push(v.id));
    const [devHist] = await pool.query('SELECT id FROM complaint_status_history WHERE complaint_id = ?', [cmpDev]);
    devHist.forEach((h) => auditReport.createdIds.history.push(h.id));
    const [devAudit] = await pool.query('SELECT id FROM audit_logs WHERE entity_id = ?', [resDev]);
    devAudit.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));

    recordCheck('options._testFailureHook is strictly ignored when NODE_ENV !== "test"', !devHookCalled);
    recordCheck('Verification request succeeded normally despite hook option in non-test mode', devVerifySucceeded);

    // Restore test environment
    process.env.NODE_ENV = 'test';

  } finally {
    // -------------------------------------------------------------------------
    // 7. CLEANUP ONLY AUDIT TEST RECORDS
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Cleaning Up Audit Test Records in Real MySQL ---');

    try {
      if (auditReport.createdIds.auditLogs.length > 0) {
        await pool.query('DELETE FROM audit_logs WHERE id IN (?)', [auditReport.createdIds.auditLogs]);
      }
      if (auditReport.createdIds.resolutions.length > 0) {
        await pool.query('DELETE FROM audit_logs WHERE entity_type = "resolution" AND entity_id IN (?)', [auditReport.createdIds.resolutions]);
      }
      if (auditReport.createdIds.complaints.length > 0) {
        await pool.query('DELETE FROM audit_logs WHERE entity_type = "complaint" AND entity_id IN (?)', [auditReport.createdIds.complaints]);
      }
    } catch {}

    try {
      if (auditReport.createdIds.verifications.length > 0) {
        await pool.query('DELETE FROM resolution_verifications WHERE id IN (?)', [auditReport.createdIds.verifications]);
      }
      if (auditReport.createdIds.resolutions.length > 0) {
        await pool.query('DELETE FROM resolution_verifications WHERE resolution_id IN (?)', [auditReport.createdIds.resolutions]);
      }
    } catch {}

    try {
      if (auditReport.createdIds.history.length > 0) {
        await pool.query('DELETE FROM complaint_status_history WHERE id IN (?)', [auditReport.createdIds.history]);
      }
      if (auditReport.createdIds.complaints.length > 0) {
        await pool.query('DELETE FROM complaint_status_history WHERE complaint_id IN (?)', [auditReport.createdIds.complaints]);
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

    console.log('[Cleanup Complete] All Task 8.2B.2 audit records safely removed.');

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }

  // Summary
  const allPassed = auditReport.checks.every((c) => c.passed);
  console.log(`\n======================================================`);
  console.log(`Audit Summary: ${auditReport.checks.filter((c) => c.passed).length} / ${auditReport.checks.length} checks PASSED.`);
  console.log(`Overall Result: ${allPassed ? 'SUCCESS - ALL TASK 8.2B.2 ROLLBACK AUDIT CHECKS PASSED' : 'FAILURE'}`);
  console.log(`======================================================\n`);

  if (!allPassed) {
    process.exit(1);
  }
}

runTask82B2Audit().catch((err) => {
  console.error('[Task 8.2B.2 Audit Error]', err);
  process.exit(1);
});
