import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

dotenv.config();

async function runRealMysqlAudit() {
  console.log('=== CAMPUS RESOLVE LEDGER: REAL MYSQL INTEGRATION AUDIT ===');
  console.log(`Connecting to: ${process.env.DB_NAME} as ${process.env.DB_USER}@${process.env.DB_HOST}:${process.env.DB_PORT}`);

  // Start HTTP server on dynamic port
  let server;
  let baseUrl;
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      console.log(`Test Express server running at: ${baseUrl}`);
      resolve();
    });
  });

  const connection = await pool.getConnection();

  // Test data IDs tracker for clean teardown
  const created = {
    deptIds: [],
    userIds: [],
    complaintIds: [],
    commitmentIds: [],
    extensionIds: [],
    auditLogIds: []
  };

  try {
    // -------------------------------------------------------------------------
    // 1. SETUP SAFE IDENTIFIABLE TEST FIXTURES
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Setting up safe test fixtures in MySQL ---');

    // Fetch existing category ID
    const [categories] = await connection.query('SELECT id FROM categories LIMIT 1');
    const categoryId = categories[0].id;

    // Create 2 Test Departments (Civil Works Dept, Electrical Dept)
    const [deptRes1] = await connection.query(
      `INSERT INTO departments (department_name, description) VALUES ('[TEST-AUDIT-DEPT] Civil Works', 'Civil test dept')`
    );
    const deptId1 = deptRes1.insertId;
    created.deptIds.push(deptId1);

    const [deptRes2] = await connection.query(
      `INSERT INTO departments (department_name, description) VALUES ('[TEST-AUDIT-DEPT] Electrical', 'Electrical test dept')`
    );
    const deptId2 = deptRes2.insertId;
    created.deptIds.push(deptId2);

    // Create Test Users (Roles: 1=Student, 2=Staff, 3=Department Head, 4=Administrator)
    // A. Staff 1 (Civil Works)
    const [staffRes] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
       VALUES ('[TEST-STAFF] John Civil', 'test-staff-civil@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 2, ?, 1)`,
      [deptId1]
    );
    const staffId = staffRes.insertId;
    created.userIds.push(staffId);

    // B. Student 1 (Civil Works)
    const [studentRes1] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
       VALUES ('[TEST-STUDENT] Alice Owner', 'test-student-alice@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 1, ?, 'STD-AUDIT-001', 1)`,
      [deptId1]
    );
    const studentId1 = studentRes1.insertId;
    created.userIds.push(studentId1);

    // C. Student 2 (Other Student)
    const [studentRes2] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
       VALUES ('[TEST-STUDENT] Bob Other', 'test-student-bob@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 1, ?, 'STD-AUDIT-002', 1)`,
      [deptId1]
    );
    const studentId2 = studentRes2.insertId;
    created.userIds.push(studentId2);

    // D. HOD 1 (Civil Works)
    const [hodRes1] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
       VALUES ('[TEST-HOD] Dr. Civil HOD', 'test-hod-civil@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 3, ?, 1)`,
      [deptId1]
    );
    const hodId1 = hodRes1.insertId;
    created.userIds.push(hodId1);

    // E. HOD 2 (Electrical Dept 2)
    const [hodRes2] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
       VALUES ('[TEST-HOD] Dr. Electrical HOD', 'test-hod-electrical@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 3, ?, 1)`,
      [deptId2]
    );
    const hodId2 = hodRes2.insertId;
    created.userIds.push(hodId2);

    // F. Administrator
    const [adminRes] = await connection.query(
      `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
       VALUES ('[TEST-ADMIN] Super Admin', 'test-admin-super@campus.edu', '$2a$12$mockhashforextensiontestingonly...', 4, NULL, 1)`
    );
    const adminId = adminRes.insertId;
    created.userIds.push(adminId);

    // Create Test Complaint
    const [complaintRes] = await connection.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, status)
       VALUES ('[TEST-CMP-001]', ?, ?, ?, 'Broken ceiling pipe leak', 'Water continuously dripping in Lab 2', 'Lab 2', 'assigned')`,
      [studentId1, categoryId, deptId1]
    );
    const complaintId = complaintRes.insertId;
    created.complaintIds.push(complaintId);

    // Create Test Commitment
    const initialDeadline = '2026-11-28 17:00:00';
    const [commitmentRes] = await connection.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'Replace broken valve', 'Zero leakage in Lab 2', ?, ?, 'active')`,
      [complaintId, staffId, deptId1, adminId, initialDeadline, initialDeadline]
    );
    const commitmentId = commitmentRes.insertId;
    created.commitmentIds.push(commitmentId);

    console.log(`Fixtures ready: Commitment #${commitmentId}, Staff #${staffId}, HOD1 #${hodId1}, HOD2 #${hodId2}, Student1 #${studentId1}`);

    // Generate JWT tokens for authenticated HTTP requests
    const staffToken = signToken({ userId: staffId, roleName: 'Staff' });
    const student1Token = signToken({ userId: studentId1, roleName: 'Student' });
    const student2Token = signToken({ userId: studentId2, roleName: 'Student' });
    const hod1Token = signToken({ userId: hodId1, roleName: 'Department Head' });
    const hod2Token = signToken({ userId: hodId2, roleName: 'Department Head' });
    const adminToken = signToken({ userId: adminId, roleName: 'Administrator' });

    // -------------------------------------------------------------------------
    // WORKFLOW A: Staff submits extension request via HTTP
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW A: Staff submits extension request (HTTP POST) ---');
    const requestedDeadline1 = '2026-12-05 18:00:00';

    const resA = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({
        requested_deadline: '2026-12-05T18:00:00.000Z',
        reason: 'Severe weather delayed supply chain delivery of replacement copper valve'
      })
    });

    const dataA = await resA.json();
    console.log(`HTTP Status: ${resA.status}`, dataA);
    if (resA.status !== 201) throw new Error(`Workflow A failed with status ${resA.status}: ${JSON.stringify(dataA)}`);

    const extensionId1 = dataA.data.extension.id;
    created.extensionIds.push(extensionId1);

    // Verify in real MySQL database
    const [dbExt1] = await connection.query('SELECT * FROM deadline_extensions WHERE id = ?', [extensionId1]);
    console.log('MySQL deadline_extensions row:', dbExt1[0]);

    const [dbComm1] = await connection.query('SELECT original_deadline, current_deadline, status FROM commitments WHERE id = ?', [commitmentId]);
    console.log('MySQL commitments deadlines after request:', dbComm1[0]);

    if (dbExt1[0].approval_status !== 'pending') throw new Error('Expected approval_status to be pending');
    if (new Date(dbComm1[0].current_deadline).getTime() !== new Date(initialDeadline).getTime()) {
      throw new Error('Commitment current_deadline should NOT have changed on request');
    }
    if (new Date(dbComm1[0].original_deadline).getTime() !== new Date(initialDeadline).getTime()) {
      throw new Error('Commitment original_deadline must NEVER change');
    }
    console.log('WORKFLOW A: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW B: HOD approves extension via HTTP
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW B: HOD approves extension (HTTP POST) ---');

    const resB = await fetch(`${baseUrl}/api/extensions/${extensionId1}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hod1Token}`
      },
      body: JSON.stringify({
        remarks: 'Approved after inspecting supply chain receipt'
      })
    });

    const dataB = await resB.json();
    console.log(`HTTP Status: ${resB.status}`, dataB);
    if (resB.status !== 200) throw new Error(`Workflow B failed with status ${resB.status}: ${JSON.stringify(dataB)}`);

    // Verify in real MySQL database
    const [dbExtApproved] = await connection.query('SELECT * FROM deadline_extensions WHERE id = ?', [extensionId1]);
    console.log('MySQL deadline_extensions row after approval:', dbExtApproved[0]);

    const [dbCommApproved] = await connection.query('SELECT original_deadline, current_deadline FROM commitments WHERE id = ?', [commitmentId]);
    console.log('MySQL commitments row after approval:', dbCommApproved[0]);

    if (dbExtApproved[0].approval_status !== 'approved') throw new Error('Expected approval_status to be approved');
    if (dbExtApproved[0].approved_by !== hodId1) throw new Error('approved_by should match HOD user ID');
    if (!dbExtApproved[0].reviewed_at) throw new Error('reviewed_at timestamp must be set');
    if (new Date(dbCommApproved[0].current_deadline).getTime() !== new Date(requestedDeadline1).getTime()) {
      throw new Error('current_deadline MUST be updated to requested_deadline');
    }
    if (new Date(dbCommApproved[0].original_deadline).getTime() !== new Date(initialDeadline).getTime()) {
      throw new Error('original_deadline must remain UNCHANGED');
    }
    console.log('WORKFLOW B: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW C: Staff submits second request & HOD rejects it
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW C: Second request and HOD rejection ---');
    const requestedDeadline2 = '2026-12-10 18:00:00';

    const resC1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({
        requested_deadline: '2026-12-10T18:00:00.000Z',
        reason: 'Additional testing of water pressure valves required'
      })
    });
    const dataC1 = await resC1.json();
    if (resC1.status !== 201) throw new Error(`Workflow C submission failed: ${JSON.stringify(dataC1)}`);
    const extensionId2 = dataC1.data.extension.id;
    created.extensionIds.push(extensionId2);

    // HOD rejects request 2
    const resC2 = await fetch(`${baseUrl}/api/extensions/${extensionId2}/reject`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hod1Token}`
      },
      body: JSON.stringify({
        remarks: 'Rejected: Maximum single extension limit reached. Accelerate existing work.'
      })
    });
    const dataC2 = await resC2.json();
    console.log(`HTTP Rejection Status: ${resC2.status}`, dataC2);
    if (resC2.status !== 200) throw new Error(`Workflow C rejection failed: ${JSON.stringify(dataC2)}`);

    // Verify rejection in real MySQL database
    const [dbExtRejected] = await connection.query('SELECT * FROM deadline_extensions WHERE id = ?', [extensionId2]);
    console.log('MySQL deadline_extensions row after rejection:', dbExtRejected[0]);

    const [dbCommAfterRejection] = await connection.query('SELECT original_deadline, current_deadline FROM commitments WHERE id = ?', [commitmentId]);
    console.log('MySQL commitments row after rejection:', dbCommAfterRejection[0]);

    if (dbExtRejected[0].approval_status !== 'rejected') throw new Error('Expected status to be rejected');
    if (!dbExtRejected[0].approval_remarks.includes('Accelerate')) throw new Error('Remarks not saved');
    // current_deadline must still be requestedDeadline1 (from first approval)
    if (new Date(dbCommAfterRejection[0].current_deadline).getTime() !== new Date(requestedDeadline1).getTime()) {
      throw new Error('current_deadline should remain at previously approved deadline');
    }
    console.log('WORKFLOW C: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW D: Student retrieves extension history & privacy scoping
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW D: Student read and privacy checks ---');

    // Student 1 (owner)
    const resD1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      headers: { Authorization: `Bearer ${student1Token}` }
    });
    const dataD1 = await resD1.json();
    console.log(`Student 1 (Owner) Status: ${resD1.status}, Count: ${dataD1.data.extensions.length}`);
    if (resD1.status !== 200 || dataD1.data.extensions.length !== 2) {
      throw new Error('Student 1 should see both extension records');
    }

    // Student 2 (other student)
    const resD2 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      headers: { Authorization: `Bearer ${student2Token}` }
    });
    console.log(`Student 2 (Non-owner) Status: ${resD2.status}`);
    if (resD2.status !== 404) {
      throw new Error(`Student 2 should be rejected with 404, got ${resD2.status}`);
    }
    console.log('WORKFLOW D: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW E: HOD Department Isolation
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW E: HOD department isolation ---');

    // Submit a 3rd pending request to test cross-department review authorization
    const resE1 = await fetch(`${baseUrl}/api/commitments/${commitmentId}/extensions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({
        requested_deadline: '2026-12-12T18:00:00.000Z',
        reason: 'Third extension request for department isolation testing'
      })
    });
    const dataE1 = await resE1.json();
    if (resE1.status !== 201) throw new Error(`Workflow E submission failed: ${JSON.stringify(dataE1)}`);
    const extensionId3 = dataE1.data.extension.id;
    created.extensionIds.push(extensionId3);

    // HOD 2 (Electrical Dept 2) attempting to approve Civil Works extension
    const resE = await fetch(`${baseUrl}/api/extensions/${extensionId3}/approve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hod2Token}`
      },
      body: JSON.stringify({ remarks: 'Cross dept unauthorized review' })
    });
    console.log(`Cross-Department HOD Status: ${resE.status}`);
    if (resE.status !== 403) {
      throw new Error(`Cross-dept HOD should be 403 Forbidden, got ${resE.status}`);
    }
    console.log('WORKFLOW E: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW F: Audit Integrity in real MySQL audit_logs
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW F: Audit trail in real MySQL audit_logs ---');

    const [auditLogs] = await connection.query(
      `SELECT id, actor_user_id, entity_type, entity_id, action, old_values, new_values, ip_address, created_at
       FROM audit_logs
       WHERE entity_type = 'deadline_extension' AND entity_id IN (?, ?)
       ORDER BY id ASC`,
      [extensionId1, extensionId2]
    );

    console.log(`Found ${auditLogs.length} audit logs in real MySQL:`);
    for (const log of auditLogs) {
      console.log(`  - Audit #${log.id}: Action='${log.action}', Actor=${log.actor_user_id}, EntityId=${log.entity_id}`);
      created.auditLogIds.push(log.id);
    }

    const actions = auditLogs.map((l) => l.action);
    if (!actions.includes('extension_requested') || !actions.includes('extension_approved') || !actions.includes('extension_rejected')) {
      throw new Error(`Missing expected audit actions: ${JSON.stringify(actions)}`);
    }
    console.log('WORKFLOW F: PASSED');

    // -------------------------------------------------------------------------
    // WORKFLOW G: Real InnoDB Concurrency & Row-Locking Test
    // -------------------------------------------------------------------------
    console.log('\n--- WORKFLOW G: Real InnoDB Concurrency Verification ---');

    // Create a new separate commitment for concurrency testing
    const [concCommRes] = await connection.query(
      `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
       VALUES (?, ?, ?, ?, 'Concurrent test task', 'Outcome', '2026-11-28 17:00:00', '2026-11-28 17:00:00', 'active')`,
      [complaintId, staffId, deptId1, adminId]
    );
    const concCommitmentId = concCommRes.insertId;
    created.commitmentIds.push(concCommitmentId);

    // Dispatch 2 concurrent HTTP requests for the same commitment simultaneously
    const [resConc1, resConc2] = await Promise.all([
      fetch(`${baseUrl}/api/commitments/${concCommitmentId}/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`
        },
        body: JSON.stringify({
          requested_deadline: '2026-12-15T18:00:00.000Z',
          reason: 'Concurrent request submission race condition test A'
        })
      }),
      fetch(`${baseUrl}/api/commitments/${concCommitmentId}/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${staffToken}`
        },
        body: JSON.stringify({
          requested_deadline: '2026-12-15T18:00:00.000Z',
          reason: 'Concurrent request submission race condition test B'
        })
      })
    ]);

    const concData1 = await resConc1.json();
    const concData2 = await resConc2.json();

    console.log(`Concurrent Submission 1 Status: ${resConc1.status}`);
    console.log(`Concurrent Submission 2 Status: ${resConc2.status}`);

    const statuses = [resConc1.status, resConc2.status].sort();
    if (statuses[0] !== 201 || statuses[1] !== 409) {
      throw new Error(`Expected exactly one 201 Created and one 409 Conflict, got ${JSON.stringify(statuses)}`);
    }

    const successfulConcExtId = resConc1.status === 201 ? concData1.data.extension.id : concData2.data.extension.id;
    created.extensionIds.push(successfulConcExtId);

    // Verify in real MySQL database that only ONE extension row exists for this commitment
    const [concDbRows] = await connection.query('SELECT count(*) as count FROM deadline_extensions WHERE commitment_id = ?', [concCommitmentId]);
    console.log(`Real MySQL row count for concurrent commitment: ${concDbRows[0].count}`);
    if (concDbRows[0].count !== 1) {
      throw new Error(`Real MySQL should contain exactly 1 extension, found ${concDbRows[0].count}`);
    }
    console.log('WORKFLOW G (Real InnoDB Concurrency): PASSED');

  } finally {
    // -------------------------------------------------------------------------
    // CLEANUP TEST FIXTURES IN STRICT DEPENDENCY ORDER
    // -------------------------------------------------------------------------
    console.log('\n--- Cleaning up test fixtures from real MySQL ---');

    if (created.auditLogIds.length > 0) {
      await connection.query(`DELETE FROM audit_logs WHERE id IN (${created.auditLogIds.join(',')})`);
      console.log(`Cleaned up ${created.auditLogIds.length} audit logs.`);
    }

    if (created.extensionIds.length > 0) {
      await connection.query(`DELETE FROM deadline_extensions WHERE id IN (${created.extensionIds.join(',')})`);
      console.log(`Cleaned up ${created.extensionIds.length} deadline extensions.`);
    }

    if (created.commitmentIds.length > 0) {
      await connection.query(`DELETE FROM commitments WHERE id IN (${created.commitmentIds.join(',')})`);
      console.log(`Cleaned up ${created.commitmentIds.length} commitments.`);
    }

    if (created.complaintIds.length > 0) {
      await connection.query(`DELETE FROM complaints WHERE id IN (${created.complaintIds.join(',')})`);
      console.log(`Cleaned up ${created.complaintIds.length} complaints.`);
    }

    if (created.userIds.length > 0) {
      await connection.query(`DELETE FROM users WHERE id IN (${created.userIds.join(',')})`);
      console.log(`Cleaned up ${created.userIds.length} users.`);
    }

    if (created.deptIds.length > 0) {
      await connection.query(`DELETE FROM departments WHERE id IN (${created.deptIds.join(',')})`);
      console.log(`Cleaned up ${created.deptIds.length} departments.`);
    }

    connection.release();
    await pool.end();
    await new Promise((resolve) => server.close(resolve));
    console.log('Teardown complete. All test records safely purged.');
  }

  console.log('\n=== ALL REAL MYSQL INTEGRATION AUDIT TESTS PASSED SUCCESSFULLY ===');
}

runRealMysqlAudit().catch((err) => {
  console.error('\n[AUDIT FAILED]:', err);
  process.exit(1);
});
