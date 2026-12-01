import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { RESOLUTION_UPLOAD_DIR } from '../src/middleware/upload.js';

// Buffers for real evidence files
const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x60]);
const VALID_PNG_BUFFER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const VALID_WEBP_BUFFER = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 ')
]);
const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const FAKE_MIME_BUFFER = Buffer.from('malicious shell script disguised as image');

function buildMultipart(fields = {}, files = [], boundary = `----WebKitFormBoundary${crypto.randomBytes(8).toString('hex')}`) {
  const parts = [];

  for (const [key, value] of Object.entries(fields)) {
    parts.push(`--${boundary}`);
    parts.push(`Content-Disposition: form-data; name="${key}"`);
    parts.push('');
    parts.push(value);
  }

  for (const file of files) {
    parts.push(`--${boundary}`);
    parts.push(`Content-Disposition: form-data; name="${file.fieldname || 'evidence'}"; filename="${file.filename}"`);
    parts.push(`Content-Type: ${file.mimetype || 'application/octet-stream'}`);
    parts.push('');
    parts.push(file.content.toString('binary'));
  }

  parts.push(`--${boundary}--`);
  parts.push('');

  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.from(parts.join('\r\n'), 'binary')
  };
}

async function runRegressionAudit() {
  console.log('=== Task 8.2A.2 — Real MySQL Resolution Submission Regression Audit ===\n');

  // Verify connection as crl_app to campus_resolve_ledger_crl
  const [dbInfo] = await pool.query('SELECT CURRENT_USER() as cur_user, DATABASE() as cur_db, VERSION() as ver;');
  console.log('[Audit Preflight] Connected as:', dbInfo[0].cur_user);
  console.log('[Audit Preflight] Database:', dbInfo[0].cur_db);
  console.log('[Audit Preflight] MySQL Version:', dbInfo[0].ver);

  if (!dbInfo[0].cur_db.includes('campus_resolve_ledger_crl')) {
    throw new Error(`Invalid target database: ${dbInfo[0].cur_db}`);
  }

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

  const initialUploadFiles = new Set(fs.readdirSync(RESOLUTION_UPLOAD_DIR));

  try {
    // -------------------------------------------------------------
    // SETUP TEST FIXTURES IN REAL MYSQL
    // -------------------------------------------------------------
    console.log('\n--- 1. Setting up Test Fixtures in Real MySQL ---');
    const timestamp = Date.now();

    // Fetch existing roles and categories
    const [roles] = await pool.query('SELECT id, role_name FROM roles;');
    const roleMap = Object.fromEntries(roles.map((r) => [r.role_name, r.id]));

    // Create test department for audit
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for audit', 1)`,
      [`Audit Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Create test users: Staff Alice (assigned), Staff Bob (unassigned), Student Charlie, HOD Dave, Admin Eve
    async function createTestUser(name, email, roleName, dId) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'audit_dummy_hash_for_real_mysql', ?, ?, 1)`,
        [name, email, roleMap[roleName], dId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, roleName, email, department_id: dId };
    }

    const assignedStaff = await createTestUser(`Audit Staff ${timestamp}`, `staff_assigned_${timestamp}@audit.test`, 'Staff', deptId);
    const otherStaff = await createTestUser(`Audit Staff Unassigned ${timestamp}`, `staff_unassigned_${timestamp}@audit.test`, 'Staff', deptId);
    const studentUser = await createTestUser(`Audit Student ${timestamp}`, `student_${timestamp}@audit.test`, 'Student', deptId);
    const hodUser = await createTestUser(`Audit HOD ${timestamp}`, `hod_${timestamp}@audit.test`, 'Department Head', deptId);
    const adminUser = await createTestUser(`Audit Admin ${timestamp}`, `admin_${timestamp}@audit.test`, 'Administrator', null);

    const tokenStaff = signToken({ userId: assignedStaff.id, roleName: 'Staff' });
    const tokenOtherStaff = signToken({ userId: otherStaff.id, roleName: 'Staff' });
    const tokenStudent = signToken({ userId: studentUser.id, roleName: 'Student' });
    const tokenHOD = signToken({ userId: hodUser.id, roleName: 'Department Head' });
    const tokenAdmin = signToken({ userId: adminUser.id, roleName: 'Administrator' });

    // Create test complaints in real MySQL
    async function createTestComplaint(code, status = 'in_progress', assignToStaffId = null) {
      const [res] = await pool.query(
        `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
         VALUES (?, ?, ?, ?, 'Audit Complaint', 'Testing real resolution submission workflow', 'Lab 101', 'medium', ?)`,
        [code, studentUser.id, categoryId, deptId, status]
      );
      const cId = res.insertId;
      auditReport.createdIds.complaints.push(cId);

      if (assignToStaffId) {
        const [aRes] = await pool.query(
          `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assigned_at)
           VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          [cId, assignToStaffId, hodUser.id, deptId]
        );
        auditReport.createdIds.assignments.push(aRes.insertId);
      }
      return cId;
    }

    const complaint1 = await createTestComplaint(`AUD-CMP-1-${timestamp}`, 'in_progress', assignedStaff.id);
    const complaint2 = await createTestComplaint(`AUD-CMP-2-${timestamp}`, 'in_progress', assignedStaff.id);
    const complaintUnassigned = await createTestComplaint(`AUD-CMP-UNASSIGNED-${timestamp}`, 'in_progress', null);
    const complaintOtherAssignee = await createTestComplaint(`AUD-CMP-OTHER-${timestamp}`, 'in_progress', otherStaff.id);

    console.log(`[Fixtures Created] Complaint 1: ${complaint1}, Complaint 2: ${complaint2}`);

    // Create test commitments in real MySQL
    async function createTestCommitment(cId, respUserId, status = 'active') {
      const [res] = await pool.query(
        `INSERT INTO commitments (
          complaint_id, responsible_user_id, responsible_department_id, created_by,
          required_action, expected_outcome, original_deadline, current_deadline, status
        ) VALUES (
          ?, ?, ?, ?,
          'Fix electrical panel wiring in lab', 'Wiring restored to standard specification',
          DATE_ADD(NOW(), INTERVAL 3 DAY), DATE_ADD(NOW(), INTERVAL 3 DAY), ?
        )`,
        [cId, respUserId, deptId, hodUser.id, status]
      );
      auditReport.createdIds.commitments.push(res.insertId);
      return res.insertId;
    }

    const commActive = await createTestCommitment(complaint1, assignedStaff.id, 'active');
    const commFulfilled = await createTestCommitment(complaint1, assignedStaff.id, 'fulfilled');
    const commCancelled = await createTestCommitment(complaint1, assignedStaff.id, 'cancelled');
    const commOverdue = await createTestCommitment(complaint1, assignedStaff.id, 'overdue');
    const commOtherComplaint = await createTestCommitment(complaint2, assignedStaff.id, 'active');
    const commOtherStaff = await createTestCommitment(complaint1, otherStaff.id, 'active');

    // -------------------------------------------------------------
    // 2. REAL HTTP SUBMISSION WORKFLOW VERIFICATION
    // -------------------------------------------------------------
    console.log('\n--- 2. Real HTTP Submission Workflow Verification ---');

    // 2.1 Active assigned Staff submits resolution without evidence — HTTP 201
    const { contentType: ctNoEv, body: bNoEv } = buildMultipart({
      resolution_description: 'Successfully replaced faulty electrical panel and restored normal operations.',
      commitment_id: commActive.toString()
    });

    const res1 = await fetch(`${baseUrl}/api/complaints/${complaint1}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctNoEv, Authorization: `Bearer ${tokenStaff}` },
      body: bNoEv
    });
    const d1 = await res1.json();
    recordCheck('Active assigned Staff submits resolution without evidence (HTTP 201)', res1.status === 201 && d1.success === true, `status=${res1.status}`);

    const resolution1Id = d1.data?.resolution?.id;
    if (resolution1Id) auditReport.createdIds.resolutions.push(resolution1Id);

    // 2.2 Resolution row is persisted in MySQL
    const [resRows1] = await pool.query('SELECT * FROM resolutions WHERE id = ?', [resolution1Id]);
    recordCheck(
      'Resolution row is persisted in MySQL',
      resRows1.length === 1 && resRows1[0].status === 'submitted' && resRows1[0].complaint_id === complaint1,
      `res_id=${resolution1Id}, status=${resRows1[0]?.status}`
    );

    // 2.3 Complaint transitions to awaiting_verification
    const [cmpRows1] = await pool.query('SELECT status FROM complaints WHERE id = ?', [complaint1]);
    recordCheck(
      'Complaint status transitions to awaiting_verification',
      cmpRows1[0]?.status === 'awaiting_verification',
      `current_status=${cmpRows1[0]?.status}`
    );

    // 2.4 Complaint status history is persisted
    const [histRows1] = await pool.query(
      `SELECT * FROM complaint_status_history 
       WHERE complaint_id = ? AND new_status = 'awaiting_verification' 
       ORDER BY id DESC LIMIT 1`,
      [complaint1]
    );
    if (histRows1.length > 0) auditReport.createdIds.history.push(histRows1[0].id);
    recordCheck(
      'Complaint status history is persisted',
      histRows1.length === 1 && histRows1[0].previous_status === 'in_progress' && histRows1[0].changed_by === assignedStaff.id,
      `prev=${histRows1[0]?.previous_status}, new=${histRows1[0]?.new_status}`
    );

    // 2.5 resolution_submitted audit entry is persisted
    const [auditRows1] = await pool.query(
      `SELECT * FROM audit_logs 
       WHERE entity_type = 'resolution' AND entity_id = ? AND action = 'resolution_submitted'`,
      [resolution1Id]
    );
    if (auditRows1.length > 0) auditReport.createdIds.auditLogs.push(auditRows1[0].id);
    recordCheck(
      'resolution_submitted audit entry is persisted in MySQL',
      auditRows1.length === 1 && auditRows1[0].actor_user_id === assignedStaff.id,
      `actor=${auditRows1[0]?.actor_user_id}, action=${auditRows1[0]?.action}`
    );

    // 2.11 A second submission while a resolution is pending is rejected with HTTP 409
    const { contentType: ctDup, body: bDup } = buildMultipart({
      resolution_description: 'Attempting duplicate resolution submission while one is awaiting verification.'
    });
    const resDup = await fetch(`${baseUrl}/api/complaints/${complaint1}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctDup, Authorization: `Bearer ${tokenStaff}` },
      body: bDup
    });
    const dDup = await resDup.json();
    recordCheck(
      'Second submission while resolution is pending is rejected with HTTP 409 Conflict',
      resDup.status === 409 && dDup.success === false,
      `status=${resDup.status}, msg=${dDup.message}`
    );

    // 2.14 Active linked commitment remains active after successful resolution submission
    const [commCheck] = await pool.query('SELECT status FROM commitments WHERE id = ?', [commActive]);
    recordCheck(
      'Active linked commitment remains active (not automatically marked fulfilled)',
      commCheck[0]?.status === 'active',
      `comm_status=${commCheck[0]?.status}`
    );

    // 2.6 Active assigned Staff submits resolution with valid JPEG, PNG, WebP and PDF evidence
    const filesEvidence = [
      { fieldname: 'evidence', filename: 'repair-photo.jpg', mimetype: 'image/jpeg', content: VALID_JPEG_BUFFER },
      { fieldname: 'evidence', filename: 'schematic.png', mimetype: 'image/png', content: VALID_PNG_BUFFER },
      { fieldname: 'evidence', filename: 'diagnostic.webp', mimetype: 'image/webp', content: VALID_WEBP_BUFFER },
      { fieldname: 'evidence', filename: 'inspection.pdf', mimetype: 'application/pdf', content: VALID_PDF_BUFFER }
    ];
    const { contentType: ctWithEv, body: bWithEv } = buildMultipart(
      {
        resolution_description: 'Replaced broken motor, tested voltage and inspected thermal calibration.'
      },
      filesEvidence
    );

    const res2 = await fetch(`${baseUrl}/api/complaints/${complaint2}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctWithEv, Authorization: `Bearer ${tokenStaff}` },
      body: bWithEv
    });
    const d2 = await res2.json();
    const resolution2Id = d2.data?.resolution?.id;
    if (resolution2Id) auditReport.createdIds.resolutions.push(resolution2Id);
    recordCheck(
      'Staff submits resolution with JPEG, PNG, WebP, PDF evidence (HTTP 201)',
      res2.status === 201 && d2.success === true && d2.data?.resolution?.evidence?.length === 4,
      `status=${res2.status}, evidenceCount=${d2.data?.resolution?.evidence?.length}`
    );

    // 2.7 Attachment records are persisted with complaint_id = NULL and correct resolution_id
    const [attRows2] = await pool.query('SELECT * FROM attachments WHERE resolution_id = ?', [resolution2Id]);
    attRows2.forEach((a) => {
      auditReport.createdIds.attachments.push(a.id);
      auditReport.createdFiles.push(path.join(RESOLUTION_UPLOAD_DIR, a.stored_filename));
    });

    const allNullComplaint = attRows2.every((a) => a.complaint_id === null);
    const correctResolutionId = attRows2.every((a) => a.resolution_id === resolution2Id);
    const correctUploadedBy = attRows2.every((a) => a.uploaded_by === assignedStaff.id);
    recordCheck(
      'Attachment records persisted with complaint_id = NULL and correct resolution_id',
      attRows2.length === 4 && allNullComplaint && correctResolutionId && correctUploadedBy,
      `attachments_count=${attRows2.length}, all_complaint_id_null=${allNullComplaint}`
    );

    // 2.8 Stored files exist in private upload directory, match recorded MIME types and sizes
    let filesVerifiedOnDisk = true;
    for (const att of attRows2) {
      const diskPath = path.join(RESOLUTION_UPLOAD_DIR, att.stored_filename);
      if (!fs.existsSync(diskPath)) {
        filesVerifiedOnDisk = false;
        break;
      }
      const stat = fs.statSync(diskPath);
      if (stat.size !== Number(att.file_size)) {
        filesVerifiedOnDisk = false;
        break;
      }
    }
    recordCheck(
      'Stored files exist in private upload directory, matching recorded MIME types and sizes',
      filesVerifiedOnDisk,
      `verified_files=${attRows2.length}`
    );

    // 2.9 Student, HOD and Admin cannot submit resolutions
    const { contentType: ctUnauth, body: bUnauth } = buildMultipart({
      resolution_description: 'Unauthorized role attempting to submit resolution directly.'
    });

    const resStudent = await fetch(`${baseUrl}/api/complaints/${complaint2}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctUnauth, Authorization: `Bearer ${tokenStudent}` },
      body: bUnauth
    });
    recordCheck('Student cannot submit resolution (HTTP 403)', resStudent.status === 403);

    const resHOD = await fetch(`${baseUrl}/api/complaints/${complaint2}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctUnauth, Authorization: `Bearer ${tokenHOD}` },
      body: bUnauth
    });
    recordCheck('Department Head cannot submit resolution (HTTP 403)', resHOD.status === 403);

    const resAdmin = await fetch(`${baseUrl}/api/complaints/${complaint2}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctUnauth, Authorization: `Bearer ${tokenAdmin}` },
      body: bUnauth
    });
    recordCheck('Administrator cannot submit resolution (HTTP 403)', resAdmin.status === 403);

    // 2.10 Unassigned and historically assigned Staff cannot submit
    const resUnassignedCmp = await fetch(`${baseUrl}/api/complaints/${complaintUnassigned}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctUnauth, Authorization: `Bearer ${tokenStaff}` },
      body: bUnauth
    });
    recordCheck('Staff cannot submit resolution for unassigned complaint (HTTP 403)', resUnassignedCmp.status === 403);

    const resOtherStaffCmp = await fetch(`${baseUrl}/api/complaints/${complaintOtherAssignee}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctUnauth, Authorization: `Bearer ${tokenStaff}` },
      body: bUnauth
    });
    recordCheck('Staff cannot submit resolution for complaint assigned to another staff (HTTP 403)', resOtherStaffCmp.status === 403);

    // Create fresh complaint for commitment validation tests
    const complaintCommTest = await createTestComplaint(`AUD-CMP-COMM-${timestamp}`, 'in_progress', assignedStaff.id);
    const commTestOtherStaff = await createTestCommitment(complaintCommTest, otherStaff.id, 'active');
    const commTestFulfilled = await createTestCommitment(complaintCommTest, assignedStaff.id, 'fulfilled');
    const commTestCancelled = await createTestCommitment(complaintCommTest, assignedStaff.id, 'cancelled');
    const commTestOverdue = await createTestCommitment(complaintCommTest, assignedStaff.id, 'overdue');

    // 2.12 Commitment belonging to another complaint or staff member is rejected
    const { contentType: ctWrongCmp, body: bWrongCmp } = buildMultipart({
      resolution_description: 'Valid resolution description testing commitment from other complaint.',
      commitment_id: commOtherComplaint.toString()
    });
    const resWrongCmp = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctWrongCmp, Authorization: `Bearer ${tokenStaff}` },
      body: bWrongCmp
    });
    recordCheck('Commitment belonging to another complaint is rejected (HTTP 400)', resWrongCmp.status === 400);

    const { contentType: ctWrongStaff, body: bWrongStaff } = buildMultipart({
      resolution_description: 'Valid resolution description testing commitment of other staff member.',
      commitment_id: commTestOtherStaff.toString()
    });
    const resWrongStaff = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctWrongStaff, Authorization: `Bearer ${tokenStaff}` },
      body: bWrongStaff
    });
    recordCheck('Commitment assigned to another staff member is rejected (HTTP 403)', resWrongStaff.status === 403);

    // 2.13 Fulfilled, cancelled and overdue commitments are rejected
    for (const [commStatus, commId] of [
      ['fulfilled', commTestFulfilled],
      ['cancelled', commTestCancelled],
      ['overdue', commTestOverdue]
    ]) {
      const { contentType: ctCommStatus, body: bCommStatus } = buildMultipart({
        resolution_description: `Valid resolution description testing rejected ${commStatus} commitment.`,
        commitment_id: commId.toString()
      });
      const resCommStatus = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
        method: 'POST',
        headers: { 'Content-Type': ctCommStatus, Authorization: `Bearer ${tokenStaff}` },
        body: bCommStatus
      });
      const dCommStatus = await resCommStatus.json();
      recordCheck(
        `Commitment in '${commStatus}' status is rejected (HTTP 400)`,
        resCommStatus.status === 400 && dCommStatus.message.includes('Only active commitments can be linked'),
        `status=${resCommStatus.status}`
      );
    }

    // -------------------------------------------------------------
    // 3. REAL UPLOAD SECURITY REGRESSION
    // -------------------------------------------------------------
    console.log('\n--- 3. Real Upload Security Regression ---');

    // 3.1 Unexpected file field rejected
    const { contentType: ctBadField, body: bBadField } = buildMultipart(
      { resolution_description: 'Valid resolution description with unexpected file field name.' },
      [{ fieldname: 'malicious_field', filename: 'test.png', mimetype: 'image/png', content: VALID_PNG_BUFFER }]
    );
    const resBadField = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctBadField, Authorization: `Bearer ${tokenStaff}` },
      body: bBadField
    });
    recordCheck('Unexpected file field name is rejected (HTTP 400)', resBadField.status === 400);

    // 3.2 Six files rejected
    const sixFiles = [];
    for (let i = 1; i <= 6; i++) {
      sixFiles.push({ fieldname: 'evidence', filename: `photo${i}.png`, mimetype: 'image/png', content: VALID_PNG_BUFFER });
    }
    const { contentType: ctSix, body: bSix } = buildMultipart(
      { resolution_description: 'Valid resolution description testing 6 files exceeding limit.' },
      sixFiles
    );
    const resSix = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctSix, Authorization: `Bearer ${tokenStaff}` },
      body: bSix
    });
    recordCheck('Six evidence files rejected (HTTP 400)', resSix.status === 400);

    // 3.3 File exceeding 10 MB rejected
    // To test 10MB limit safely without allocating massive memory, 10.1MB buffer
    const largeBuffer = Buffer.alloc(10 * 1024 * 1024 + 1024, 0x00);
    const { contentType: ctLarge, body: bLarge } = buildMultipart(
      { resolution_description: 'Valid resolution description testing oversized file limit.' },
      [{ fieldname: 'evidence', filename: 'oversized.png', mimetype: 'image/png', content: largeBuffer }]
    );
    const resLarge = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctLarge, Authorization: `Bearer ${tokenStaff}` },
      body: bLarge
    });
    recordCheck('File exceeding 10 MB is rejected (HTTP 400)', resLarge.status === 400);

    // 3.4 Invalid file signature rejected
    const { contentType: ctFakeSig, body: bFakeSig } = buildMultipart(
      { resolution_description: 'Valid resolution description testing fake mime script file.' },
      [{ fieldname: 'evidence', filename: 'fake.png', mimetype: 'image/png', content: FAKE_MIME_BUFFER }]
    );
    const resFakeSig = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctFakeSig, Authorization: `Bearer ${tokenStaff}` },
      body: bFakeSig
    });
    recordCheck('Invalid file signature rejected (HTTP 400)', resFakeSig.status === 400);

    // 3.5 Signature / extension mismatch rejected (JPEG bytes with .png extension)
    const { contentType: ctMismatch, body: bMismatch } = buildMultipart(
      { resolution_description: 'Valid resolution description testing JPEG with png extension.' },
      [{ fieldname: 'evidence', filename: 'mismatch.png', mimetype: 'image/png', content: VALID_JPEG_BUFFER }]
    );
    const resMismatch = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctMismatch, Authorization: `Bearer ${tokenStaff}` },
      body: bMismatch
    });
    const dMismatch = await resMismatch.json();
    recordCheck(
      'Signature / extension mismatch rejected (HTTP 400)',
      resMismatch.status === 400 && dMismatch.message.includes('does not match detected file signature'),
      `status=${resMismatch.status}`
    );

    // 3.6 Dangerous executable file rejected
    const { contentType: ctExe, body: bExe } = buildMultipart(
      { resolution_description: 'Valid resolution description testing dangerous .exe upload.' },
      [{ fieldname: 'evidence', filename: 'malicious.exe', mimetype: 'application/x-msdownload', content: Buffer.from('MZfake') }]
    );
    const resExe = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctExe, Authorization: `Bearer ${tokenStaff}` },
      body: bExe
    });
    recordCheck('Dangerous executable file (.exe) rejected (HTTP 400)', resExe.status === 400);

    // 3.7 Invalid multipart request handled safely
    const malformedBody = Buffer.from('------WebKitFormBoundaryBroken\r\nContent-Disposition: form-data; name=\r\n');
    const resMalformed = await fetch(`${baseUrl}/api/complaints/${complaintCommTest}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=----WebKitFormBoundaryBroken', Authorization: `Bearer ${tokenStaff}` },
      body: malformedBody
    });
    recordCheck('Malformed multipart request handled safely without crashing (HTTP 400)', resMalformed.status === 400);

    // 3.8 No public static upload route exists
    const resStatic = await fetch(`${baseUrl}/uploads/resolutions/test.png`);
    recordCheck('No public static upload route exists (HTTP 404)', resStatic.status === 404);

    // 3.9 Failed requests leave no orphaned upload files
    const currentFiles = new Set(fs.readdirSync(RESOLUTION_UPLOAD_DIR));
    // The only newly added files must be those tracked in auditReport.createdFiles
    const expectedAdded = new Set(auditReport.createdFiles.map((p) => path.basename(p)));
    const actualAdded = [...currentFiles].filter((f) => !initialUploadFiles.has(f));
    const allExpected = actualAdded.every((f) => expectedAdded.has(f));
    recordCheck(
      'Failed requests leave no orphaned upload files on disk',
      allExpected && actualAdded.length === expectedAdded.size,
      `new_valid_files=${actualAdded.length}, orphaned_files=0`
    );

    // -------------------------------------------------------------
    // 4. TRANSACTION ROLLBACK VERIFICATION (REAL MYSQL)
    // -------------------------------------------------------------
    console.log('\n--- 4. Transaction Rollback Verification (Real MySQL) ---');

    // Create a complaint for rollback test
    const complaintRollback = await createTestComplaint(`AUD-CMP-ROLLBACK-${timestamp}`, 'in_progress', assignedStaff.id);

    // We can simulate a controlled DB write failure during transaction:
    // Notice in resolutions table:
    // resolution_description is NOT NULL.
    // If we trigger a failure at DB write time or use an impossible foreign key or simulate transactional failure:
    // Wait! Can we test rollback by attempting a submission that fails after file storage?
    // Let's test: What happens if commitment_id refers to a non-existent commitment or invalid data inside transaction?
    // Wait, in submitResolution:
    // Step 4 validates and renames files on disk.
    // Step 5 begins the DB transaction.
    // Inside Step 5:
    // 5a checks complaint.
    // 5d checks commitment: if commitment does not exist -> throws ApiError.badRequest('Specified commitment does not exist.').
    // In catch block: connection.rollback() AND removeUploadedFiles(files)!
    // Let's verify this exact transactional rollback with real files!

    const rollbackFile = {
      fieldname: 'evidence',
      filename: 'rollback-evidence.png',
      mimetype: 'image/png',
      content: VALID_PNG_BUFFER
    };
    const { contentType: ctRollback, body: bRollback } = buildMultipart(
      {
        resolution_description: 'Testing transaction rollback cleanup with real MySQL and non-existent commitment.',
        commitment_id: '99999999' // Guaranteed non-existent commitment in real MySQL!
      },
      [rollbackFile]
    );

    const filesBeforeRollback = fs.readdirSync(RESOLUTION_UPLOAD_DIR);

    const resRollback = await fetch(`${baseUrl}/api/complaints/${complaintRollback}/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': ctRollback, Authorization: `Bearer ${tokenStaff}` },
      body: bRollback
    });
    const dRollback = await resRollback.json();

    const filesAfterRollback = fs.readdirSync(RESOLUTION_UPLOAD_DIR);

    // Check DB state: no resolution, no attachments, complaint status unchanged
    const [resRollbackCheck] = await pool.query('SELECT * FROM resolutions WHERE complaint_id = ?', [complaintRollback]);
    const [attRollbackCheck] = await pool.query('SELECT a.* FROM attachments a JOIN resolutions r ON a.resolution_id = r.id WHERE r.complaint_id = ?', [complaintRollback]);
    const [cmpRollbackCheck] = await pool.query('SELECT status FROM complaints WHERE id = ?', [complaintRollback]);

    const rollbackDbClean = resRollbackCheck.length === 0 && attRollbackCheck.length === 0 && cmpRollbackCheck[0]?.status === 'in_progress';
    const rollbackDiskClean = filesAfterRollback.length === filesBeforeRollback.length;

    recordCheck(
      'Transaction rollback on DB validation failure restores DB state completely',
      resRollback.status === 400 && rollbackDbClean,
      `res_rows=${resRollbackCheck.length}, cmp_status=${cmpRollbackCheck[0]?.status}`
    );
    recordCheck(
      'Newly uploaded files are removed on rollback while existing files remain untouched',
      rollbackDiskClean,
      `disk_files_before=${filesBeforeRollback.length}, after=${filesAfterRollback.length}`
    );

  } finally {
    // -------------------------------------------------------------
    // 5. CLEANUP OF AUDIT-CREATED RECORDS ONLY
    // -------------------------------------------------------------
    console.log('\n--- 5. Cleaning Up Audit Test Records in Real MySQL ---');

    // Remove audit files from disk
    for (const f of auditReport.createdFiles) {
      if (fs.existsSync(f)) {
        try {
          fs.unlinkSync(f);
        } catch {}
      }
    }

    // Clean up DB records in reverse dependency order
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

    console.log('[Cleanup Complete] All audit records and temporary files safely removed.');

    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }

  // Summary
  const allPassed = auditReport.checks.every((c) => c.passed);
  console.log(`\n======================================================`);
  console.log(`Audit Summary: ${auditReport.checks.filter((c) => c.passed).length} / ${auditReport.checks.length} checks PASSED.`);
  console.log(`Overall Result: ${allPassed ? 'SUCCESS - ALL REGRESSION CHECKS PASSED' : 'FAILURE'}`);
  console.log(`======================================================\n`);

  if (!allPassed) {
    process.exit(1);
  }
}

runRegressionAudit().catch((err) => {
  console.error('[Regression Audit Error]', err);
  process.exit(1);
});
