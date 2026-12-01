import pool from '../src/config/database.js';
import app from '../src/app.js';
import { signToken } from '../src/utils/jwt.js';
import dotenv from 'dotenv';

dotenv.config();

async function runCommitmentAudit() {
  console.log('===============================================================');
  console.log('TASK 7.5B: REAL MYSQL COMMITMENT MODULE REGRESSION AUDIT');
  console.log('Target DB:', process.env.DB_NAME, 'User:', process.env.DB_USER);
  console.log('===============================================================\n');

  // Start HTTP server on ephemeral port
  let server;
  let baseUrl;
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      console.log(`[HTTP Server] Listening on ${baseUrl}`);
      resolve();
    });
  });

  const connection = await pool.getConnection();

  // Audit results tracker
  const auditResults = {
    schemaInspections: {},
    apiTests: [],
    databaseVerifications: [],
    extensionCompatibility: [],
    cleanupCount: 0
  };

  const created = {
    deptIds: [],
    userIds: [],
    complaintIds: [],
    assignmentIds: [],
    commitmentIds: [],
    extensionIds: [],
    auditLogIds: []
  };

  try {
    // -------------------------------------------------------------------------
    // 1. AUDIT EVIDENCE & RESOLUTION SCHEMA (Task 7.5B #4B, #4C)
    // -------------------------------------------------------------------------
    console.log('--- 1. Auditing Resolution & Evidence Database Schema ---');
    
    // Check if resolution_evidence exists
    const [evidenceTableCheck] = await connection.query(
      `SELECT TABLE_NAME 
       FROM information_schema.TABLES 
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'resolution_evidence'`,
      [process.env.DB_NAME]
    );

    const resolutionEvidenceExists = evidenceTableCheck.length > 0;
    console.log(`[Schema Check] Table 'resolution_evidence' exists?: ${resolutionEvidenceExists}`);
    auditResults.schemaInspections.resolutionEvidenceExists = resolutionEvidenceExists;

    // Inspect actual tables related to resolution and attachments
    const [relatedTables] = await connection.query(
      `SELECT TABLE_NAME 
       FROM information_schema.TABLES 
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('resolutions', 'attachments', 'resolution_verifications', 'complaints', 'commitments')
       ORDER BY TABLE_NAME`,
      [process.env.DB_NAME]
    );
    console.log('[Schema Check] Existing related tables:', relatedTables.map(t => t.TABLE_NAME));
    auditResults.schemaInspections.relatedTables = relatedTables.map(t => t.TABLE_NAME);

    // Inspect columns of 'attachments'
    const [attachmentColumns] = await connection.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE 
       FROM information_schema.COLUMNS 
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'attachments'
       ORDER BY ORDINAL_POSITION`,
      [process.env.DB_NAME]
    );
    console.log('[Schema Check] attachments table columns:');
    attachmentColumns.forEach(c => console.log(`  - ${c.COLUMN_NAME} (${c.COLUMN_TYPE}, nullable: ${c.IS_NULLABLE})`));
    auditResults.schemaInspections.attachmentColumns = attachmentColumns;

    // Inspect columns of 'resolutions'
    const [resolutionColumns] = await connection.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE 
       FROM information_schema.COLUMNS 
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'resolutions'
       ORDER BY ORDINAL_POSITION`,
      [process.env.DB_NAME]
    );
    console.log('[Schema Check] resolutions table columns:');
    resolutionColumns.forEach(c => console.log(`  - ${c.COLUMN_NAME} (${c.COLUMN_TYPE}, nullable: ${c.IS_NULLABLE})`));
    auditResults.schemaInspections.resolutionColumns = resolutionColumns;

    // Inspect columns of 'resolution_verifications'
    const [verificationColumns] = await connection.query(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE 
       FROM information_schema.COLUMNS 
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'resolution_verifications'
       ORDER BY ORDINAL_POSITION`,
      [process.env.DB_NAME]
    );
    console.log('[Schema Check] resolution_verifications table columns:');
    verificationColumns.forEach(c => console.log(`  - ${c.COLUMN_NAME} (${c.COLUMN_TYPE}, nullable: ${c.IS_NULLABLE})`));
    auditResults.schemaInspections.verificationColumns = verificationColumns;


    // -------------------------------------------------------------------------
    // 2. SETUP ISOLATED TEST FIXTURES
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Setting Up Isolated Test Fixtures in Real MySQL ---');
    const [categories] = await connection.query('SELECT id FROM categories LIMIT 1');
    const categoryId = categories[0].id;

    // Departments
    const [d1] = await connection.query("INSERT INTO departments (department_name, description) VALUES ('[TEST-75B] Facilities Mgmt', 'Audit dept 1')");
    const deptId1 = d1.insertId;
    created.deptIds.push(deptId1);

    const [d2] = await connection.query("INSERT INTO departments (department_name, description) VALUES ('[TEST-75B] IT Services', 'Audit dept 2')");
    const deptId2 = d2.insertId;
    created.deptIds.push(deptId2);

    // Users
    // Staff 1 (Dept 1) - Current Active Staff
    const [uStaff1] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Staff Alice', 'staff1-75b@campus.edu', '$2a$12$mockhash...', 2, ?, 1)",
      [deptId1]
    );
    const staff1Id = uStaff1.insertId;
    created.userIds.push(staff1Id);

    // Staff 2 (Dept 1) - Historical Staff (will be unassigned)
    const [uStaff2] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Staff Bob Historical', 'staff2-75b@campus.edu', '$2a$12$mockhash...', 2, ?, 1)",
      [deptId1]
    );
    const staff2Id = uStaff2.insertId;
    created.userIds.push(staff2Id);

    // Staff 3 (Dept 2) - Cross Dept Staff
    const [uStaff3] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Staff Charlie IT', 'staff3-75b@campus.edu', '$2a$12$mockhash...', 2, ?, 1)",
      [deptId2]
    );
    const staff3Id = uStaff3.insertId;
    created.userIds.push(staff3Id);

    // HOD 1 (Dept 1)
    const [uHod1] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Dr. Facilities HOD', 'hod1-75b@campus.edu', '$2a$12$mockhash...', 3, ?, 1)",
      [deptId1]
    );
    const hod1Id = uHod1.insertId;
    created.userIds.push(hod1Id);

    // HOD 2 (Dept 2)
    const [uHod2] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Dr. IT HOD', 'hod2-75b@campus.edu', '$2a$12$mockhash...', 3, ?, 1)",
      [deptId2]
    );
    const hod2Id = uHod2.insertId;
    created.userIds.push(hod2Id);

    // Student 1 (Dept 1) - Owner
    const [uStudent1] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active) VALUES ('[TEST-75B] Student Dave Owner', 'student1-75b@campus.edu', '$2a$12$mockhash...', 1, ?, 'STD-75B-01', 1)",
      [deptId1]
    );
    const student1Id = uStudent1.insertId;
    created.userIds.push(student1Id);

    // Student 2 (Dept 1) - Non-Owner
    const [uStudent2] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active) VALUES ('[TEST-75B] Student Eve NonOwner', 'student2-75b@campus.edu', '$2a$12$mockhash...', 1, ?, 'STD-75B-02', 1)",
      [deptId1]
    );
    const student2Id = uStudent2.insertId;
    created.userIds.push(student2Id);

    // Administrator
    const [uAdmin] = await connection.query(
      "INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active) VALUES ('[TEST-75B] Super Admin', 'admin-75b@campus.edu', '$2a$12$mockhash...', 4, NULL, 1)"
    );
    const adminId = uAdmin.insertId;
    created.userIds.push(adminId);

    // Complaint 1 (Dept 1, Student 1)
    const [cmp] = await connection.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, status)
       VALUES ('[TEST-CMP-75B]', ?, ?, ?, 'HVAC Chiller Unit Broken', 'Chiller compressor offline in Building B', 'Bldg B Room 101', 'assigned')`,
      [student1Id, categoryId, deptId1]
    );
    const complaintId = cmp.insertId;
    created.complaintIds.push(complaintId);

    // Assignments:
    // A. Historical assignment for Staff 2 (unassigned_at IS NOT NULL)
    const [asgnHist] = await connection.query(
      `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assignment_notes, assigned_at, unassigned_at)
       VALUES (?, ?, ?, ?, 'Initially assigned to Staff Bob', DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 2 DAY))`,
      [complaintId, staff2Id, hod1Id, deptId1]
    );
    created.assignmentIds.push(asgnHist.insertId);

    // B. Active assignment for Staff 1 (unassigned_at IS NULL)
    const [asgnActive] = await connection.query(
      `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assignment_notes, assigned_at, unassigned_at)
       VALUES (?, ?, ?, ?, 'Reassigned to Staff Alice for repair', DATE_SUB(NOW(), INTERVAL 2 DAY), NULL)`,
      [complaintId, staff1Id, hod1Id, deptId1]
    );
    created.assignmentIds.push(asgnActive.insertId);

    console.log(`[Fixtures Created] Complaint #${complaintId}, Active Staff #${staff1Id}, Historical Staff #${staff2Id}`);

    // Auth Tokens
    const staff1Token = signToken({ userId: staff1Id, roleName: 'Staff' });
    const staff2Token = signToken({ userId: staff2Id, roleName: 'Staff' });
    const staff3Token = signToken({ userId: staff3Id, roleName: 'Staff' });
    const hod1Token = signToken({ userId: hod1Id, roleName: 'Department Head' });
    const hod2Token = signToken({ userId: hod2Id, roleName: 'Department Head' });
    const student1Token = signToken({ userId: student1Id, roleName: 'Student' });
    const student2Token = signToken({ userId: student2Id, roleName: 'Student' });
    const adminToken = signToken({ userId: adminId, roleName: 'Administrator' });


    // -------------------------------------------------------------------------
    // 3. REAL HTTP API & DATABASE AUDIT
    // -------------------------------------------------------------------------

    // TEST A: Historical Assignment Staff 2 attempts commitment creation
    console.log('\n--- 3A. Verifying Historical Assignment Does NOT Grant Access ---');
    const deadlineFuture = new Date(Date.now() + 7 * 86400000).toISOString();
    const resA = await fetch(`${baseUrl}/api/complaints/${complaintId}/commitments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff2Token}` },
      body: JSON.stringify({
        required_action: 'Replace compressor pump',
        expected_outcome: 'Chiller temperature restored',
        deadline: deadlineFuture
      })
    });
    console.log(`[API Test A] Historical Staff 2 creation HTTP status: ${resA.status} (Expected: 403)`);
    if (resA.status !== 403) throw new Error(`Expected 403 Forbidden for historical staff, got ${resA.status}`);
    auditResults.apiTests.push({ test: 'Historical staff commitment creation rejected', status: resA.status, pass: true });

    // Historical Staff 2 attempts to view commitments for complaint
    const resA2 = await fetch(`${baseUrl}/api/complaints/${complaintId}/commitments`, {
      headers: { Authorization: `Bearer ${staff2Token}` }
    });
    console.log(`[API Test A2] Historical Staff 2 view list HTTP status: ${resA2.status} (Expected: 403)`);
    if (resA2.status !== 403) throw new Error(`Expected 403 for historical staff list, got ${resA2.status}`);
    auditResults.apiTests.push({ test: 'Historical staff commitment list rejected', status: resA2.status, pass: true });


    // TEST B: Active Staff 1 creates commitment
    console.log('\n--- 3B. Verifying Active Staff Commitment Creation ---');
    const resB = await fetch(`${baseUrl}/api/complaints/${complaintId}/commitments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({
        required_action: 'Replace compressor pump and recharge refrigerant',
        expected_outcome: 'Chiller operational at 4 degrees C',
        deadline: deadlineFuture
      })
    });
    const dataB = await resB.json();
    console.log(`[API Test B] Active Staff 1 creation HTTP status: ${resB.status}`, dataB);
    if (resB.status !== 201) throw new Error(`Expected 201 Created for active staff, got ${resB.status}`);
    const commitmentId = dataB.data.commitment.id;
    created.commitmentIds.push(commitmentId);
    auditResults.apiTests.push({ test: 'Active staff commitment creation succeeded', status: resB.status, commitmentId, pass: true });

    // Verify row in real MySQL database
    const [dbCommitment] = await connection.query('SELECT * FROM commitments WHERE id = ?', [commitmentId]);
    console.log('[DB Verify B] Stored commitment row in MySQL:', dbCommitment[0]);
    if (dbCommitment[0].responsible_user_id !== staff1Id) throw new Error('responsible_user_id mismatch');
    if (dbCommitment[0].responsible_department_id !== deptId1) throw new Error('responsible_department_id mismatch');
    if (dbCommitment[0].status !== 'active') throw new Error('commitment status should be active');
    auditResults.databaseVerifications.push({ test: 'Commitment persisted with active staff and dept', pass: true });


    // TEST C: Commitment Scoping & Retrieval
    console.log('\n--- 3C. Verifying Role-Scoped Commitment Retrieval ---');
    // 1. Complaint Owner Student 1
    const resC1 = await fetch(`${baseUrl}/api/complaints/${complaintId}/commitments`, {
      headers: { Authorization: `Bearer ${student1Token}` }
    });
    const dataC1 = await resC1.json();
    console.log(`[API Test C1] Student 1 Owner list HTTP status: ${resC1.status}, count: ${dataC1.data.length}`);
    if (resC1.status !== 200 || dataC1.data.length !== 1) throw new Error('Owner should see commitment');
    if (!dataC1.data[0].responsible_department_name) throw new Error('responsible_department_name must be populated');
    console.log('  -> responsible_department_name correctly retrieved:', dataC1.data[0].responsible_department_name);

    // 2. Unrelated Student 2
    const resC2 = await fetch(`${baseUrl}/api/complaints/${complaintId}/commitments`, {
      headers: { Authorization: `Bearer ${student2Token}` }
    });
    console.log(`[API Test C2] Student 2 Non-owner list HTTP status: ${resC2.status} (Expected: 404)`);
    if (resC2.status !== 404) throw new Error(`Expected 404 for non-owner student, got ${resC2.status}`);

    // 3. Single Commitment Details by Owner Student
    const resC3 = await fetch(`${baseUrl}/api/commitments/${commitmentId}`, {
      headers: { Authorization: `Bearer ${student1Token}` }
    });
    const dataC3 = await resC3.json();
    console.log(`[API Test C3] Student 1 Owner getById HTTP status: ${resC3.status}`);
    if (resC3.status !== 200) throw new Error('Owner should retrieve single commitment');

    // 4. Cross-department Staff 3
    const resC4 = await fetch(`${baseUrl}/api/commitments/${commitmentId}`, {
      headers: { Authorization: `Bearer ${staff3Token}` }
    });
    console.log(`[API Test C4] Unassigned Staff 3 getById HTTP status: ${resC4.status} (Expected: 403)`);
    if (resC4.status !== 403) throw new Error(`Expected 403 for unassigned staff, got ${resC4.status}`);

    // 5. Cross-department HOD 2
    const resC5 = await fetch(`${baseUrl}/api/commitments/${commitmentId}`, {
      headers: { Authorization: `Bearer ${hod2Token}` }
    });
    console.log(`[API Test C5] Cross-dept HOD 2 getById HTTP status: ${resC5.status} (Expected: 403)`);
    if (resC5.status !== 403) throw new Error(`Expected 403 for cross-dept HOD, got ${resC5.status}`);

    // 6. Own department HOD 1
    const resC6 = await fetch(`${baseUrl}/api/commitments/${commitmentId}`, {
      headers: { Authorization: `Bearer ${hod1Token}` }
    });
    console.log(`[API Test C6] Own-dept HOD 1 getById HTTP status: ${resC6.status} (Expected: 200)`);
    if (resC6.status !== 200) throw new Error(`Expected 200 for own HOD, got ${resC6.status}`);

    // 7. Administrator
    const resC7 = await fetch(`${baseUrl}/api/commitments/${commitmentId}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    console.log(`[API Test C7] Administrator getById HTTP status: ${resC7.status} (Expected: 200)`);
    if (resC7.status !== 200) throw new Error(`Expected 200 for admin, got ${resC7.status}`);
    auditResults.apiTests.push({ test: 'Role-scoped retrieval and scoping boundaries passed', pass: true });


    // TEST D: Commitment Status Lifecycle & Complaint Non-Closure
    console.log('\n--- 3D. Verifying Commitment Status Transitions & Complaint Integrity ---');
    // Student cannot update status
    const resD1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${student1Token}` },
      body: JSON.stringify({ status: 'fulfilled' })
    });
    console.log(`[API Test D1] Student status update HTTP status: ${resD1.status} (Expected: 403)`);
    if (resD1.status !== 403) throw new Error(`Expected 403 for student status update, got ${resD1.status}`);

    // HOD 2 cannot update Dept 1 commitment
    const resD2 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hod2Token}` },
      body: JSON.stringify({ status: 'fulfilled' })
    });
    console.log(`[API Test D2] Cross-dept HOD status update HTTP status: ${resD2.status} (Expected: 403)`);
    if (resD2.status !== 403) throw new Error(`Expected 403 for cross-dept HOD update, got ${resD2.status}`);

    // Active Staff 1 marks fulfilled
    const resD3 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({ status: 'fulfilled' })
    });
    console.log(`[API Test D3] Active Staff 1 marks fulfilled HTTP status: ${resD3.status}`);
    if (resD3.status !== 200) throw new Error(`Expected 200 for staff status update, got ${resD3.status}`);

    // Check DB: commitment is fulfilled, but complaint status remains 'assigned'
    const [dbCommD] = await connection.query('SELECT status, fulfilled_at FROM commitments WHERE id = ?', [commitmentId]);
    const [dbCmpD] = await connection.query('SELECT status FROM complaints WHERE id = ?', [complaintId]);
    console.log(`[DB Verify D] Commitment status in MySQL: ${dbCommD[0].status}, fulfilled_at: ${dbCommD[0].fulfilled_at}`);
    console.log(`[DB Verify D] Complaint status in MySQL: ${dbCmpD[0].status} (CONFIRMATION: NOT RESOLVED OR CLOSED)`);
    if (dbCommD[0].status !== 'fulfilled' || !dbCommD[0].fulfilled_at) throw new Error('Commitment should be fulfilled');
    if (dbCmpD[0].status !== 'assigned') throw new Error('Fulfillment must NEVER automatically resolve or close complaint');
    auditResults.databaseVerifications.push({ test: 'Commitment fulfilled without auto-closing complaint', pass: true });


    // TEST E: Reopening Fulfilled Commitment
    console.log('\n--- 3E. Verifying Reopening Fulfilled Commitment ---');
    // Staff cannot reopen
    const resE1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({ status: 'active', reason: 'Attempting reopening' })
    });
    console.log(`[API Test E1] Staff reopening attempt HTTP status: ${resE1.status} (Expected: 403)`);
    if (resE1.status !== 403) throw new Error(`Expected 403 for staff reopening, got ${resE1.status}`);

    // HOD reopening without valid reason is rejected
    const resE2 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hod1Token}` },
      body: JSON.stringify({ status: 'active', reason: ' ' })
    });
    console.log(`[API Test E2] HOD reopening without reason HTTP status: ${resE2.status} (Expected: 400)`);
    if (resE2.status !== 400) throw new Error(`Expected 400 for reopening without reason, got ${resE2.status}`);

    // HOD reopens with valid reason
    const reopeningReason = 'Refrigerant pressure dropped below threshold during audit test';
    const resE3 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hod1Token}` },
      body: JSON.stringify({ status: 'active', reason: reopeningReason })
    });
    console.log(`[API Test E3] HOD reopening with valid reason HTTP status: ${resE3.status}`);
    if (resE3.status !== 200) throw new Error(`Expected 200 for valid HOD reopening, got ${resE3.status}`);

    // Check DB & Audit log
    const [dbCommE] = await connection.query('SELECT status FROM commitments WHERE id = ?', [commitmentId]);
    console.log(`[DB Verify E] Commitment status in MySQL after reopen: ${dbCommE[0].status}`);
    if (dbCommE[0].status !== 'active') throw new Error('Commitment should be active again');

    const [dbAuditE] = await connection.query(
      "SELECT * FROM audit_logs WHERE entity_type = 'commitment' AND entity_id = ? AND action = 'commitment_reopened' ORDER BY id DESC LIMIT 1",
      [commitmentId]
    );
    console.log('[DB Verify E] Audit log for commitment_reopened:', dbAuditE[0]);
    if (!dbAuditE || dbAuditE.length === 0) throw new Error('Missing audit log for commitment_reopened');
    if (dbAuditE[0].actor_user_id !== hod1Id) throw new Error('Audit actor_user_id should match HOD 1');
    auditResults.databaseVerifications.push({ test: 'Reopening verified with mandatory reason and audit entry', pass: true });


    // TEST F: DB Trigger Enforcing Original Deadline Immutability
    console.log('\n--- 3F. Verifying Trigger Immutability of original_deadline in MySQL ---');
    let triggerFired = false;
    try {
      await connection.query(
        "UPDATE commitments SET original_deadline = '2099-12-31 23:59:59' WHERE id = ?",
        [commitmentId]
      );
    } catch (triggerErr) {
      triggerFired = true;
      console.log(`[DB Trigger Verify] Direct UPDATE blocked as expected: [${triggerErr.code}] ${triggerErr.message}`);
    }
    if (!triggerFired) throw new Error('Trigger trg_commitments_prevent_original_deadline_update failed to fire!');
    auditResults.databaseVerifications.push({ test: 'Database trigger enforces absolute original_deadline immutability', pass: true });


    // TEST G: Integration with Deadline Extensions (Approve & Reject Endpoints)
    console.log('\n--- 3G. Verifying Integration with Deadline Extensions & Actual Endpoints ---');
    const initialDeadlines = (await connection.query('SELECT original_deadline, current_deadline FROM commitments WHERE id = ?', [commitmentId]))[0][0];
    console.log('[Extension Test] Current DB Deadlines before extension:', initialDeadlines);

    // 1. Staff 1 requests extension via POST /api/commitments/:id/extensions
    const requestedDeadlineG1 = new Date(Date.now() + 14 * 86400000).toISOString();
    const resG1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({
        requested_deadline: requestedDeadlineG1,
        reason: 'Specialized compressor gaskets shipment delayed'
      })
    });
    const dataG1 = await resG1.json();
    console.log(`[API Test G1] Staff 1 requests extension HTTP status: ${resG1.status}`);
    if (resG1.status !== 201) throw new Error(`Extension request failed: ${JSON.stringify(dataG1)}`);
    const extId1 = dataG1.data.extension.id;
    created.extensionIds.push(extId1);

    // 2. HOD 1 approves extension via actual mounted endpoint: POST /api/extensions/:id/approve
    console.log(`[API Test G2] HOD 1 calling POST /api/extensions/${extId1}/approve ...`);
    const resG2 = await fetch(`${baseUrl}/api/extensions/${extId1}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hod1Token}` },
      body: JSON.stringify({ remarks: 'Approved after verifying logistics tracking receipt' })
    });
    const dataG2 = await resG2.json();
    console.log(`[API Test G2] HOD 1 approve HTTP status: ${resG2.status}`);
    if (resG2.status !== 200) throw new Error(`Approve endpoint failed: ${JSON.stringify(dataG2)}`);

    // Verify DB deadlines after approval: current_deadline updated, original_deadline unchanged
    const [dbDeadlinesApproved] = await connection.query('SELECT original_deadline, current_deadline FROM commitments WHERE id = ?', [commitmentId]);
    console.log('[DB Verify G2] DB Deadlines after approval:', dbDeadlinesApproved[0]);
    if (new Date(dbDeadlinesApproved[0].original_deadline).getTime() !== new Date(initialDeadlines.original_deadline).getTime()) {
      throw new Error('original_deadline must remain strictly unchanged upon approval');
    }
    if (new Date(dbDeadlinesApproved[0].current_deadline).getTime() === new Date(initialDeadlines.current_deadline).getTime()) {
      throw new Error('current_deadline must be updated upon approval');
    }
    auditResults.extensionCompatibility.push({ test: 'Approval updates current_deadline and preserves original_deadline', pass: true });

    // 3. Staff 1 requests second extension
    const requestedDeadlineG2 = new Date(Date.now() + 21 * 86400000).toISOString();
    const resG3 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${staff1Token}` },
      body: JSON.stringify({
        requested_deadline: requestedDeadlineG2,
        reason: 'Secondary inspection of coolant valves requested'
      })
    });
    const dataG3 = await resG3.json();
    console.log(`[API Test G3] Staff 1 requests 2nd extension HTTP status: ${resG3.status}`);
    if (resG3.status !== 201) throw new Error(`2nd extension request failed: ${JSON.stringify(dataG3)}`);
    const extId2 = dataG3.data.extension.id;
    created.extensionIds.push(extId2);

    // 4. HOD 1 rejects second extension via actual mounted endpoint: POST /api/extensions/:id/reject
    console.log(`[API Test G4] HOD 1 calling POST /api/extensions/${extId2}/reject ...`);
    const resG4 = await fetch(`${baseUrl}/api/extensions/${extId2}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${hod1Token}` },
      body: JSON.stringify({ remarks: 'Rejected: Overdue threshold already reached. Escalate to facilities chair.' })
    });
    const dataG4 = await resG4.json();
    console.log(`[API Test G4] HOD 1 reject HTTP status: ${resG4.status}`);
    if (resG4.status !== 200) throw new Error(`Reject endpoint failed: ${JSON.stringify(dataG4)}`);

    // Verify DB deadlines after rejection: BOTH remain unchanged
    const [dbDeadlinesRejected] = await connection.query('SELECT original_deadline, current_deadline FROM commitments WHERE id = ?', [commitmentId]);
    console.log('[DB Verify G4] DB Deadlines after rejection:', dbDeadlinesRejected[0]);
    if (new Date(dbDeadlinesRejected[0].original_deadline).getTime() !== new Date(dbDeadlinesApproved[0].original_deadline).getTime()) {
      throw new Error('original_deadline changed upon rejection!');
    }
    if (new Date(dbDeadlinesRejected[0].current_deadline).getTime() !== new Date(dbDeadlinesApproved[0].current_deadline).getTime()) {
      throw new Error('current_deadline changed upon rejection!');
    }
    auditResults.extensionCompatibility.push({ test: 'Rejection preserves both original and current deadlines', pass: true });

    console.log('\n===============================================================');
    console.log('ALL REAL MYSQL REGRESSION AUDIT WORKFLOWS PASSED SUCCESSFULLY!');
    console.log('===============================================================');

  } finally {
    // -------------------------------------------------------------------------
    // 4. SAFE PURGE IN REVERSE DEPENDENCY ORDER
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Safe Teardown: Purging Test Records in Dependency Order ---');
    
    // Audit logs for commitments and complaints created
    if (created.commitmentIds.length > 0) {
      await connection.query("DELETE FROM audit_logs WHERE entity_type = 'commitment' AND entity_id IN (?)", [created.commitmentIds]);
    }
    if (created.extensionIds.length > 0) {
      await connection.query("DELETE FROM audit_logs WHERE entity_type = 'deadline_extension' AND entity_id IN (?)", [created.extensionIds]);
    }
    if (created.complaintIds.length > 0) {
      await connection.query("DELETE FROM audit_logs WHERE entity_type = 'complaint' AND entity_id IN (?)", [created.complaintIds]);
    }

    // Extensions
    if (created.extensionIds.length > 0) {
      await connection.query('DELETE FROM deadline_extensions WHERE id IN (?)', [created.extensionIds]);
    }

    // Commitments
    if (created.commitmentIds.length > 0) {
      await connection.query('DELETE FROM commitments WHERE id IN (?)', [created.commitmentIds]);
    }

    // Assignments
    if (created.assignmentIds.length > 0) {
      await connection.query('DELETE FROM complaint_assignments WHERE id IN (?)', [created.assignmentIds]);
    }

    // Complaints
    if (created.complaintIds.length > 0) {
      await connection.query('DELETE FROM complaints WHERE id IN (?)', [created.complaintIds]);
    }

    // Users
    if (created.userIds.length > 0) {
      await connection.query('DELETE FROM users WHERE id IN (?)', [created.userIds]);
    }

    // Departments
    if (created.deptIds.length > 0) {
      await connection.query('DELETE FROM departments WHERE id IN (?)', [created.deptIds]);
    }

    console.log('[Teardown Completed] All created test fixtures purged successfully. Zero orphaned rows.');

    connection.release();
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
  }
}

runCommitmentAudit().catch(err => {
  console.error('\n[AUDIT FAILED]:', err);
  process.exit(1);
});
