import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { RESOLUTION_UPLOAD_DIR } from '../src/middleware/upload.js';

async function runTask82BRealMySQLAudit() {
  console.log('=== Task 8.2B — Real MySQL Resolution Verification & Complaint Closure Audit ===\n');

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
      attachments: [],
      verifications: [],
      history: [],
      auditLogs: []
    },
    createdFiles: []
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
    // 1. SETUP FIXTURES
    console.log('\n--- 1. Setting up Test Fixtures in Real MySQL ---');

    const [roles] = await pool.query('SELECT id, role_name FROM roles;');
    const roleMap = Object.fromEntries(roles.map((r) => [r.role_name, r.id]));

    // Create test department
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for 8.2B audit', 1)`,
      [`Audit 8.2B Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Create test users
    async function createTestUser(name, email, roleName, dId) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'dummy_hash_for_82b_real_mysql', ?, ?, 1)`,
        [name, email, roleMap[roleName], dId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, roleName, email, department_id: dId };
    }

    const studentOwner = await createTestUser(`Student Owner ${timestamp}`, `student_owner_${timestamp}@audit.test`, 'Student', deptId);
    const studentOther = await createTestUser(`Student Other ${timestamp}`, `student_other_${timestamp}@audit.test`, 'Student', deptId);
    const staffUser = await createTestUser(`Staff Alice ${timestamp}`, `staff_alice_${timestamp}@audit.test`, 'Staff', deptId);
    const hodUser = await createTestUser(`HOD Dave ${timestamp}`, `hod_dave_${timestamp}@audit.test`, 'Department Head', deptId);
    const adminUser = await createTestUser(`Admin Eve ${timestamp}`, `admin_eve_${timestamp}@audit.test`, 'Administrator', null);

    const tokenOwner = signToken({ userId: studentOwner.id, roleName: 'Student' });
    const tokenOther = signToken({ userId: studentOther.id, roleName: 'Student' });
    const tokenStaff = signToken({ userId: staffUser.id, roleName: 'Staff' });
    const tokenHOD = signToken({ userId: hodUser.id, roleName: 'Department Head' });
    const tokenAdmin = signToken({ userId: adminUser.id, roleName: 'Administrator' });

    // Create Complaints in awaiting_verification status
    async function createComplaintWithAssignment(code) {
      const [cRes] = await pool.query(
        `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
         VALUES (?, ?, ?, ?, 'Lab Equipment Complaint', 'AC malfunctioning in lab', 'Block B', 'medium', 'awaiting_verification')`,
        [code, studentOwner.id, categoryId, deptId]
      );
      const cId = cRes.insertId;
      auditReport.createdIds.complaints.push(cId);

      const [aRes] = await pool.query(
        `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assigned_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [cId, staffUser.id, hodUser.id, deptId]
      );
      auditReport.createdIds.assignments.push(aRes.insertId);

      return cId;
    }

    const complaintAccept = await createComplaintWithAssignment(`AUD-82B-ACC-${timestamp}`);
    const complaintDispute = await createComplaintWithAssignment(`AUD-82B-DISP-${timestamp}`);

    // Create submitted Resolutions for both complaints
    async function createResolution(cId, description) {
      const [rRes] = await pool.query(
        `INSERT INTO resolutions (complaint_id, commitment_id, submitted_by, resolution_description, status, submitted_at)
         VALUES (?, NULL, ?, ?, 'submitted', CURRENT_TIMESTAMP)`,
        [cId, staffUser.id, description]
      );
      const rId = rRes.insertId;
      auditReport.createdIds.resolutions.push(rId);
      return rId;
    }

    const resolutionAcceptId = await createResolution(complaintAccept, 'Completed full electrical and refrigerant repair on the condenser unit.');
    const resolutionDisputeId = await createResolution(complaintDispute, 'Re-tightened loose mounting bracket on air intake register.');

    // Create disk file and attachment row for resolutionAccept
    const evidenceFilename = `evidence_${timestamp}.png`;
    const evidenceDiskPath = path.join(RESOLUTION_UPLOAD_DIR, evidenceFilename);
    const mockContent = 'MOCK_ATTACHMENT_CONTENT_PNG';
    fs.writeFileSync(evidenceDiskPath, mockContent);
    auditReport.createdFiles.push(evidenceDiskPath);

    const [attRes] = await pool.query(
      `INSERT INTO attachments (
        complaint_id, resolution_id, uploaded_by, original_filename, stored_filename, mime_type, file_size, storage_path, uploaded_at
      ) VALUES (NULL, ?, ?, 'repair_proof.png', ?, 'image/png', ?, ?, CURRENT_TIMESTAMP)`,
      [resolutionAcceptId, staffUser.id, evidenceFilename, Buffer.byteLength(mockContent), `uploads/resolutions/${evidenceFilename}`]
    );
    const attachmentId = attRes.insertId;
    auditReport.createdIds.attachments.push(attachmentId);

    console.log(`[Fixtures Created] ComplaintAccept: ${complaintAccept}, ResolutionAccept: ${resolutionAcceptId}`);
    console.log(`[Fixtures Created] ComplaintDispute: ${complaintDispute}, ResolutionDispute: ${resolutionDisputeId}`);

    // -------------------------------------------------------------------------
    // 2. RESOLUTION HISTORY & DETAIL SCOPING
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Resolution History & Individual Detail Verification ---');

    // 2.1 GET /api/complaints/:id/resolutions (Student Owner)
    const resHistOwner = await fetch(`${baseUrl}/api/complaints/${complaintAccept}/resolutions`, {
      headers: { Authorization: `Bearer ${tokenOwner}` }
    });
    const dHistOwner = await resHistOwner.json();
    recordCheck(
      'Complaint-owning Student can view resolution history (HTTP 200)',
      resHistOwner.status === 200 && dHistOwner.data.resolutions.length === 1 && dHistOwner.data.resolutions[0].evidence.length === 1,
      `status=${resHistOwner.status}, count=${dHistOwner.data?.resolutions?.length}`
    );

    // 2.2 GET /api/complaints/:id/resolutions (Unrelated Student returns 404)
    const resHistOther = await fetch(`${baseUrl}/api/complaints/${complaintAccept}/resolutions`, {
      headers: { Authorization: `Bearer ${tokenOther}` }
    });
    recordCheck('Unrelated Student receives 404 Not Found for resolution history', resHistOther.status === 404);

    // 2.3 GET /api/resolutions/:id (Individual Detail)
    const resDetail = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}`, {
      headers: { Authorization: `Bearer ${tokenOwner}` }
    });
    const dDetail = await resDetail.json();
    recordCheck(
      'Complaint-owning Student can view single resolution detail (HTTP 200)',
      resDetail.status === 200 && dDetail.data.resolution.id === resolutionAcceptId && dDetail.data.resolution.evidence[0].storage_path === undefined,
      `status=${resDetail.status}, hasStoragePath=${'storage_path' in (dDetail.data?.resolution?.evidence?.[0] || {})}`
    );

    // 2.4 Private Evidence Download
    const resDownload = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/attachments/${attachmentId}`, {
      headers: { Authorization: `Bearer ${tokenOwner}` }
    });
    const downloadContent = await resDownload.text();
    recordCheck(
      'Authenticated Student can download private evidence file (HTTP 200)',
      resDownload.status === 200 && downloadContent === 'MOCK_ATTACHMENT_CONTENT_PNG',
      `status=${resDownload.status}, bytes=${downloadContent.length}`
    );

    // 2.5 Unrelated Student downloading evidence receives 404
    const resDownloadOther = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/attachments/${attachmentId}`, {
      headers: { Authorization: `Bearer ${tokenOther}` }
    });
    recordCheck('Unrelated Student cannot download private evidence (HTTP 404)', resDownloadOther.status === 404);

    // -------------------------------------------------------------------------
    // 3. STUDENT RESOLUTION ACCEPTANCE WORKFLOW
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Student Resolution Acceptance Workflow ---');

    const resAccept = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({
        decision: 'accepted',
        remarks: 'Repair has been verified and everything operates according to specifications.'
      })
    });
    const dAccept = await resAccept.json();
    recordCheck(
      'Student accepts resolution successfully (HTTP 200)',
      resAccept.status === 200 && dAccept.data.decision === 'accepted' && dAccept.data.complaint_status === 'closed',
      `status=${resAccept.status}, decision=${dAccept.data?.decision}`
    );

    // Verify MySQL state for Acceptance
    const [resDbAcc] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resolutionAcceptId]);
    recordCheck('Resolution status in MySQL updated to accepted', resDbAcc[0]?.status === 'accepted');

    const [verDbAcc] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resolutionAcceptId]);
    if (verDbAcc.length > 0) auditReport.createdIds.verifications.push(verDbAcc[0].id);
    recordCheck(
      'resolution_verifications row inserted in MySQL with status accepted',
      verDbAcc.length === 1 && verDbAcc[0].verification_status === 'accepted' && verDbAcc[0].verified_by === studentOwner.id
    );

    const [cmpDbAcc] = await pool.query('SELECT status, closed_at FROM complaints WHERE id = ?', [complaintAccept]);
    recordCheck(
      'Complaint status in MySQL updated to closed with populated closed_at timestamp',
      cmpDbAcc[0]?.status === 'closed' && cmpDbAcc[0]?.closed_at !== null,
      `status=${cmpDbAcc[0]?.status}, closed_at=${cmpDbAcc[0]?.closed_at}`
    );

    const [histDbAcc] = await pool.query(
      `SELECT * FROM complaint_status_history WHERE complaint_id = ? AND new_status = 'closed'`,
      [complaintAccept]
    );
    if (histDbAcc.length > 0) auditReport.createdIds.history.push(histDbAcc[0].id);
    recordCheck(
      'complaint_status_history row inserted for closure',
      histDbAcc.length === 1 && histDbAcc[0].previous_status === 'awaiting_verification' && histDbAcc[0].changed_by === studentOwner.id
    );

    const [auditDbAcc] = await pool.query(
      `SELECT * FROM audit_logs WHERE (entity_type = 'resolution' AND entity_id = ? AND action = 'resolution_accepted')
                                  OR (entity_type = 'complaint' AND entity_id = ? AND action = 'complaint_closed')`,
      [resolutionAcceptId, complaintAccept]
    );
    auditDbAcc.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));
    recordCheck(
      'Both resolution_accepted and complaint_closed audit log entries persisted in MySQL',
      auditDbAcc.length === 2,
      `audit_count=${auditDbAcc.length}`
    );

    // -------------------------------------------------------------------------
    // 4. STUDENT RESOLUTION DISPUTE WORKFLOW
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Student Resolution Dispute Workflow ---');

    const disputeRemarks = 'The air register is still rattling loudly and vibrating when air flow is turned on.';

    const resDispute = await fetch(`${baseUrl}/api/resolutions/${resolutionDisputeId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({
        decision: 'disputed',
        remarks: disputeRemarks
      })
    });
    const dDispute = await resDispute.json();
    recordCheck(
      'Student disputes resolution successfully (HTTP 200)',
      resDispute.status === 200 && dDispute.data.decision === 'disputed' && dDispute.data.complaint_status === 'reopened',
      `status=${resDispute.status}, decision=${dDispute.data?.decision}`
    );

    // Verify MySQL state for Dispute
    const [resDbDisp] = await pool.query('SELECT status FROM resolutions WHERE id = ?', [resolutionDisputeId]);
    recordCheck('Resolution status in MySQL updated to disputed', resDbDisp[0]?.status === 'disputed');

    const [verDbDisp] = await pool.query('SELECT * FROM resolution_verifications WHERE resolution_id = ?', [resolutionDisputeId]);
    if (verDbDisp.length > 0) auditReport.createdIds.verifications.push(verDbDisp[0].id);
    recordCheck(
      'resolution_verifications row inserted in MySQL with status disputed and student remarks',
      verDbDisp.length === 1 && verDbDisp[0].verification_status === 'disputed' && verDbDisp[0].remarks === disputeRemarks
    );

    const [cmpDbDisp] = await pool.query('SELECT status FROM complaints WHERE id = ?', [complaintDispute]);
    recordCheck('Complaint status in MySQL updated to reopened', cmpDbDisp[0]?.status === 'reopened');

    const [histDbDisp] = await pool.query(
      `SELECT * FROM complaint_status_history WHERE complaint_id = ? AND new_status = 'reopened'`,
      [complaintDispute]
    );
    if (histDbDisp.length > 0) auditReport.createdIds.history.push(histDbDisp[0].id);
    recordCheck(
      'complaint_status_history row inserted for reopening with dispute remarks',
      histDbDisp.length === 1 && histDbDisp[0].previous_status === 'awaiting_verification' && histDbDisp[0].remarks.includes(disputeRemarks)
    );

    const [auditDbDisp] = await pool.query(
      `SELECT * FROM audit_logs WHERE entity_type = 'resolution' AND entity_id = ? AND action = 'resolution_disputed'`,
      [resolutionDisputeId]
    );
    auditDbDisp.forEach((a) => auditReport.createdIds.auditLogs.push(a.id));
    recordCheck(
      'resolution_disputed audit log entry persisted in MySQL',
      auditDbDisp.length === 1 && auditDbDisp[0].actor_user_id === studentOwner.id
    );

    // -------------------------------------------------------------------------
    // 5. SECURITY & INTEGRITY CONSTRAINTS
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Security & Integrity Constraints Verification ---');

    // 5.1 Repeated verification is rejected
    const resRepeat = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'accepted', remarks: 'Trying to accept again.' })
    });
    recordCheck('Repeated verification of already accepted resolution is rejected (HTTP 400)', resRepeat.status === 400);

    // 5.2 Staff, HOD, and Admin cannot verify resolutions
    const resStaffVerify = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenStaff}` },
      body: JSON.stringify({ decision: 'accepted' })
    });
    recordCheck('Staff cannot verify resolution (HTTP 403)', resStaffVerify.status === 403);

    const resHodVerify = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenHOD}` },
      body: JSON.stringify({ decision: 'accepted' })
    });
    recordCheck('Department Head cannot verify resolution (HTTP 403)', resHodVerify.status === 403);

    const resAdminVerify = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenAdmin}` },
      body: JSON.stringify({ decision: 'accepted' })
    });
    recordCheck('Administrator cannot verify resolution (HTTP 403)', resAdminVerify.status === 403);

    // 5.3 Dispute remarks validation: <15 chars rejected
    const resShortDispute = await fetch(`${baseUrl}/api/resolutions/${resolutionAcceptId}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenOwner}` },
      body: JSON.stringify({ decision: 'disputed', remarks: 'Bad repair' })
    });
    recordCheck('Dispute with remarks < 15 characters rejected (HTTP 400)', resShortDispute.status === 400);

  } finally {
    // -------------------------------------------------------------------------
    // 6. SAFE CLEANUP OF AUDIT TEST RECORDS IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Cleaning Up Audit Test Records in Real MySQL ---');

    for (const f of auditReport.createdFiles) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {}
      }
    }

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
      if (auditReport.createdIds.attachments.length > 0) {
        await pool.query('DELETE FROM attachments WHERE id IN (?)', [auditReport.createdIds.attachments]);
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

    console.log('[Cleanup Complete] All Task 8.2B audit records safely removed.');

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }

  // Summary
  const allPassed = auditReport.checks.every((c) => c.passed);
  console.log(`\n======================================================`);
  console.log(`Audit Summary: ${auditReport.checks.filter((c) => c.passed).length} / ${auditReport.checks.length} checks PASSED.`);
  console.log(`Overall Result: ${allPassed ? 'SUCCESS - ALL TASK 8.2B REGRESSION CHECKS PASSED' : 'FAILURE'}`);
  console.log(`======================================================\n`);

  if (!allPassed) {
    process.exit(1);
  }
}

runTask82BRealMySQLAudit().catch((err) => {
  console.error('[Task 8.2B Audit Error]', err);
  process.exit(1);
});
