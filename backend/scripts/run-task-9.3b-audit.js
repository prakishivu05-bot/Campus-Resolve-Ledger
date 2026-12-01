import pool from '../src/config/database.js';
import { ComplaintService } from '../src/services/complaint.service.js';
import { CommitmentService } from '../src/services/commitment.service.js';
import { ExtensionService } from '../src/services/extension.service.js';
import { ResolutionService } from '../src/services/resolution.service.js';
import { NotificationService } from '../src/services/notification.service.js';

async function runTask93BAudit() {
  console.log('=== Task 9.3B — Transactional Business-Event Notification Real MySQL Audit ===\n');

  // Preflight database verification
  const [dbInfo] = await pool.query('SELECT CURRENT_USER() as cur_user, DATABASE() as cur_db, VERSION() as ver;');
  console.log('[Audit Preflight] Connected as:', dbInfo[0].cur_user);
  console.log('[Audit Preflight] Database:', dbInfo[0].cur_db);
  console.log('[Audit Preflight] MySQL Version:', dbInfo[0].ver);

  const auditReport = {
    checks: [],
    createdIds: {
      departments: [],
      users: [],
      complaints: [],
      commitments: [],
      extensions: [],
      resolutions: [],
      notifications: []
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
    console.log('\n--- 1. Setting up Fixtures in Real MySQL ---');

    const [roles] = await pool.query('SELECT id, role_name FROM roles;');
    const roleMap = Object.fromEntries(roles.map((r) => [r.role_name, r.id]));

    // 1. Create Department
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for 9.3B audit', 1)`,
      [`Audit 9.3B Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Helper to create test user
    async function createTestUser(name, email, roleName) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'dummy_hash_for_93b_audit', ?, ?, 1)`,
        [name, email, roleMap[roleName], deptId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, role: roleName, department_id: deptId, email };
    }

    const hodUser = await createTestUser(`HOD ${timestamp}`, `hod_${timestamp}@audit.test`, 'Department Head');
    const studentUser = await createTestUser(`Student ${timestamp}`, `student_${timestamp}@audit.test`, 'Student');
    const staffUser1 = await createTestUser(`Staff1 ${timestamp}`, `staff1_${timestamp}@audit.test`, 'Staff');
    const staffUser2 = await createTestUser(`Staff2 ${timestamp}`, `staff2_${timestamp}@audit.test`, 'Staff');

    // Update department head
    await pool.query('UPDATE departments SET department_head_id = ? WHERE id = ?', [hodUser.id, deptId]);

    // -------------------------------------------------------------------------
    // 2. WORKFLOW 1: COMPLAINT SUBMISSION
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Business Event 1: Complaint Submission ---');
    const complaint = await ComplaintService.createComplaint(
      studentUser.id,
      {
        title: `Audit Complaint 9.3B ${timestamp}`,
        description: 'Verifying in-app notifications generated upon complaint submission.',
        category_id: categoryId,
        department_id: deptId,
        location: 'Building B Room 101',
        severity: 'high'
      },
      '127.0.0.1'
    );
    auditReport.createdIds.complaints.push(complaint.id);

    // Query notifications created in MySQL
    const [subNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title, message FROM notifications WHERE complaint_id = ? ORDER BY id ASC',
      [complaint.id]
    );
    subNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const studentSubNotif = subNotifs.find((n) => n.recipient_user_id === studentUser.id);
    const hodSubNotif = subNotifs.find((n) => n.recipient_user_id === hodUser.id);

    recordCheck(
      'Event 1: Complaint submission creates notification for Student in MySQL',
      Boolean(studentSubNotif && studentSubNotif.notification_type === 'complaint_submitted'),
      `Notif ID: ${studentSubNotif?.id}`
    );
    recordCheck(
      'Event 1: Complaint submission creates notification for Department Head in MySQL',
      Boolean(hodSubNotif && hodSubNotif.notification_type === 'complaint_submitted'),
      `Notif ID: ${hodSubNotif?.id}`
    );

    // -------------------------------------------------------------------------
    // 3. WORKFLOW 2: COMPLAINT ASSIGNMENT & REASSIGNMENT
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Business Event 2 & 3: Complaint Assignment & Reassignment ---');
    // Initial assignment to Staff 1
    await ComplaintService.assignComplaint(
      complaint.id,
      {
        assigned_to: staffUser1.id,
        assignment_notes: 'Initial assignment to primary technician'
      },
      hodUser,
      '127.0.0.1'
    );

    const [assignNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE complaint_id = ? AND notification_type = "complaint_assigned" ORDER BY id DESC LIMIT 2',
      [complaint.id]
    );
    assignNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const staff1AssignNotif = assignNotifs.find((n) => n.recipient_user_id === staffUser1.id);
    const studentAssignNotif = assignNotifs.find((n) => n.recipient_user_id === studentUser.id);

    recordCheck(
      'Event 2: Assignment creates notification for assigned Staff in MySQL',
      Boolean(staff1AssignNotif),
      `Notif ID: ${staff1AssignNotif?.id}`
    );
    recordCheck(
      'Event 2: Assignment creates notification for Student in MySQL',
      Boolean(studentAssignNotif),
      `Notif ID: ${studentAssignNotif?.id}`
    );

    // Reassignment to Staff 2
    await ComplaintService.assignComplaint(
      complaint.id,
      {
        assigned_to: staffUser2.id,
        assignment_notes: 'Reassigned due to scheduling priority'
      },
      hodUser,
      '127.0.0.1'
    );

    const [reassignNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE complaint_id = ? ORDER BY id DESC LIMIT 3',
      [complaint.id]
    );
    reassignNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const staff2AssignNotif = reassignNotifs.find((n) => n.recipient_user_id === staffUser2.id);
    const outgoingStaffNotif = reassignNotifs.find((n) => n.recipient_user_id === staffUser1.id && n.notification_type === 'complaint_reassigned');

    recordCheck(
      'Event 3: Reassignment creates notification for new assigned Staff in MySQL',
      Boolean(staff2AssignNotif),
      `Notif ID: ${staff2AssignNotif?.id}`
    );
    recordCheck(
      'Event 3: Reassignment creates notification for outgoing Staff in MySQL',
      Boolean(outgoingStaffNotif),
      `Notif ID: ${outgoingStaffNotif?.id}`
    );

    // -------------------------------------------------------------------------
    // 4. WORKFLOW 3: COMMITMENT CREATION & EXTENSION
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Business Event 4 & 5: Commitment Creation & Extension Request ---');
    const futureDate = new Date(Date.now() + 7 * 86400000).toISOString();
    const commitment = await CommitmentService.createCommitment(
      complaint.id,
      {
        required_action: 'Replace faulty electrical wiring',
        expected_outcome: 'System safely operational',
        deadline: futureDate,
        responsible_user_id: staffUser2.id
      },
      hodUser,
      '127.0.0.1'
    );
    auditReport.createdIds.commitments.push(commitment.id);

    const [commitNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE commitment_id = ? AND notification_type = "commitment_created"',
      [commitment.id]
    );
    commitNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const studentCommitNotif = commitNotifs.find((n) => n.recipient_user_id === studentUser.id);
    const staffCommitNotif = commitNotifs.find((n) => n.recipient_user_id === staffUser2.id);

    recordCheck(
      'Event 4: Commitment creation creates notification for Student in MySQL',
      Boolean(studentCommitNotif),
      `Notif ID: ${studentCommitNotif?.id}`
    );
    recordCheck(
      'Event 4: Commitment creation creates notification for responsible Staff in MySQL',
      Boolean(staffCommitNotif),
      `Notif ID: ${staffCommitNotif?.id}`
    );

    // Extension request by Staff 2
    const extensionDate = new Date(Date.now() + 14 * 86400000).toISOString();
    const extension = await ExtensionService.requestExtension(
      commitment.id,
      {
        requested_deadline: extensionDate,
        reason: 'Awaiting replacement copper cables from vendor delivery'
      },
      staffUser2,
      '127.0.0.1'
    );
    auditReport.createdIds.extensions.push(extension.id);

    const [extReqNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE commitment_id = ? AND notification_type = "extension_requested"',
      [commitment.id]
    );
    extReqNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const hodExtNotif = extReqNotifs.find((n) => n.recipient_user_id === hodUser.id);
    recordCheck(
      'Event 5: Extension request creates notification for HOD in MySQL',
      Boolean(hodExtNotif),
      `Notif ID: ${hodExtNotif?.id}`
    );

    // Extension approval by HOD
    await ExtensionService.approveExtension(
      extension.id,
      { remarks: 'Approved due to documented supply chain delay' },
      hodUser,
      '127.0.0.1'
    );

    const [extApprNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE commitment_id = ? AND notification_type = "extension_approved"',
      [commitment.id]
    );
    extApprNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const staffExtApprNotif = extApprNotifs.find((n) => n.recipient_user_id === staffUser2.id);
    const studentExtApprNotif = extApprNotifs.find((n) => n.recipient_user_id === studentUser.id);

    recordCheck(
      'Event 6: Extension approval creates notification for Staff in MySQL',
      Boolean(staffExtApprNotif),
      `Notif ID: ${staffExtApprNotif?.id}`
    );
    recordCheck(
      'Event 6: Extension approval creates notification for Student in MySQL',
      Boolean(studentExtApprNotif),
      `Notif ID: ${studentExtApprNotif?.id}`
    );

    // -------------------------------------------------------------------------
    // 5. WORKFLOW 4: RESOLUTION SUBMISSION & VERIFICATION (DISPUTE)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Business Event 7 & 8: Resolution Submission & Dispute ---');
    const resolution = await ResolutionService.submitResolution(
      complaint.id,
      {
        resolution_description: 'Replaced all damaged wiring and tested circuit breaker stability.',
        commitment_id: commitment.id
      },
      [],
      staffUser2,
      '127.0.0.1'
    );
    auditReport.createdIds.resolutions.push(resolution.id);

    const [resSubNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title FROM notifications WHERE complaint_id = ? AND notification_type = "resolution_submitted"',
      [complaint.id]
    );
    resSubNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const studentResSubNotif = resSubNotifs.find((n) => n.recipient_user_id === studentUser.id);
    const hodResSubNotif = resSubNotifs.find((n) => n.recipient_user_id === hodUser.id);

    recordCheck(
      'Event 7: Resolution submission creates notification for Student in MySQL',
      Boolean(studentResSubNotif),
      `Notif ID: ${studentResSubNotif?.id}`
    );
    recordCheck(
      'Event 7: Resolution submission creates notification for HOD in MySQL',
      Boolean(hodResSubNotif),
      `Notif ID: ${hodResSubNotif?.id}`
    );

    // Student disputes resolution
    const disputeRemarks = 'The circuit breaker tripped immediately upon connecting testing equipment.';
    await ResolutionService.verifyResolution(
      resolution.id,
      {
        decision: 'disputed',
        remarks: disputeRemarks
      },
      studentUser,
      '127.0.0.1'
    );

    const [resDispNotifs] = await pool.query(
      'SELECT id, recipient_user_id, notification_type, title, message FROM notifications WHERE complaint_id = ? AND notification_type = "resolution_disputed"',
      [complaint.id]
    );
    resDispNotifs.forEach((n) => auditReport.createdIds.notifications.push(n.id));

    const staffDispNotif = resDispNotifs.find((n) => n.recipient_user_id === staffUser2.id);
    const hodDispNotif = resDispNotifs.find((n) => n.recipient_user_id === hodUser.id);

    recordCheck(
      'Event 8: Dispute creates notification for Staff in MySQL containing dispute remarks',
      Boolean(staffDispNotif && staffDispNotif.message.includes('circuit breaker tripped')),
      `Notif ID: ${staffDispNotif?.id}`
    );
    recordCheck(
      'Event 8: Dispute creates notification for HOD in MySQL',
      Boolean(hodDispNotif),
      `Notif ID: ${hodDispNotif?.id}`
    );

    // -------------------------------------------------------------------------
    // 6. WORKFLOW 5: TRANSACTIONAL ATOMICITY & ROLLBACK IN REAL MYSQL
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Business Event 9: Transactional Rollback Atomicity ---');
    // Test that an injected failure during transactional notification rolls back the outer business writes
    const preCount = await pool.query('SELECT COUNT(*) as cnt FROM commitments WHERE complaint_id = ?', [complaint.id]);
    const initialCommitmentCount = preCount[0][0].cnt;

    // Use a transaction connection directly simulating the business transaction
    const testConn = await pool.getConnection();
    await testConn.beginTransaction();
    let rollbackSuccess = false;
    try {
      // 1. Insert a commitment
      await testConn.query(
        `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
         VALUES (?, ?, ?, ?, 'Action to be rolled back', 'Outcome', NOW() + INTERVAL 5 DAY, NOW() + INTERVAL 5 DAY, 'active')`,
        [complaint.id, staffUser2.id, deptId, hodUser.id]
      );

      // 2. Intentionally pass an invalid recipient user (user 9999999 does not exist, triggering MySQL foreign key constraint error)
      await NotificationService.createNotification(
        {
          recipient_user_id: 9999999, // non-existent user
          complaint_id: complaint.id,
          notification_type: 'commitment_created',
          title: 'Rollback Test',
          message: 'This should fail and roll back'
        },
        testConn
      );

      await testConn.commit();
    } catch (err) {
      // Rollback the transaction upon failure
      await testConn.rollback();
      rollbackSuccess = true;
    } finally {
      testConn.release();
    }

    const postCount = await pool.query('SELECT COUNT(*) as cnt FROM commitments WHERE complaint_id = ?', [complaint.id]);
    const finalCommitmentCount = postCount[0][0].cnt;

    recordCheck(
      'Event 9: Notification failure triggers complete transaction rollback in real MySQL (no partial writes)',
      rollbackSuccess && initialCommitmentCount === finalCommitmentCount,
      `Commitments before: ${initialCommitmentCount}, after: ${finalCommitmentCount}`
    );

    // -------------------------------------------------------------------------
    // 7. SUMMARY & INTEGRITY CHECK
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Notifications Consistency Verification ---');
    const [allNotifs] = await pool.query(
      `SELECT n.id, n.notification_type, n.recipient_user_id, u.full_name, n.title
       FROM notifications n
       JOIN users u ON n.recipient_user_id = u.id
       WHERE n.complaint_id = ?
       ORDER BY n.id ASC`,
      [complaint.id]
    );

    recordCheck(
      'Event 10: In-app notifications properly stored with intact foreign keys and data integrity',
      allNotifs.length >= 8,
      `Total notifications created for audit complaint: ${allNotifs.length}`
    );

  } catch (err) {
    console.error('\n[FATAL AUDIT ERROR]', err);
    recordCheck('Fatal exception occurred during audit', false, err.message);
  } finally {
    console.log('\n--- Cleanup: Purging Audit Fixtures from Real MySQL ---');
    try {
      // Clean up in reverse dependency order
      if (auditReport.createdIds.notifications.length > 0) {
        await pool.query('DELETE FROM notifications WHERE id IN (?)', [auditReport.createdIds.notifications]);
      }
      if (auditReport.createdIds.resolutions.length > 0) {
        await pool.query('DELETE FROM resolution_verifications WHERE resolution_id IN (?)', [auditReport.createdIds.resolutions]);
        await pool.query('DELETE FROM attachments WHERE resolution_id IN (?)', [auditReport.createdIds.resolutions]);
        await pool.query('DELETE FROM resolutions WHERE id IN (?)', [auditReport.createdIds.resolutions]);
      }
      if (auditReport.createdIds.extensions.length > 0) {
        await pool.query('DELETE FROM deadline_extensions WHERE id IN (?)', [auditReport.createdIds.extensions]);
      }
      if (auditReport.createdIds.commitments.length > 0) {
        await pool.query('DELETE FROM commitments WHERE id IN (?)', [auditReport.createdIds.commitments]);
      }
      if (auditReport.createdIds.complaints.length > 0) {
        await pool.query('DELETE FROM complaint_assignments WHERE complaint_id IN (?)', [auditReport.createdIds.complaints]);
        await pool.query('DELETE FROM complaint_status_history WHERE complaint_id IN (?)', [auditReport.createdIds.complaints]);
        await pool.query('DELETE FROM audit_logs WHERE entity_type = "complaint" AND entity_id IN (?)', [auditReport.createdIds.complaints]);
        await pool.query('DELETE FROM complaints WHERE id IN (?)', [auditReport.createdIds.complaints]);
      }
      if (auditReport.createdIds.users.length > 0) {
        // Clear department head reference before deleting user
        if (auditReport.createdIds.departments.length > 0) {
          await pool.query('UPDATE departments SET department_head_id = NULL WHERE id IN (?)', [auditReport.createdIds.departments]);
        }
        await pool.query('DELETE FROM users WHERE id IN (?)', [auditReport.createdIds.users]);
      }
      if (auditReport.createdIds.departments.length > 0) {
        await pool.query('DELETE FROM departments WHERE id IN (?)', [auditReport.createdIds.departments]);
      }
      console.log('[Cleanup] Fixtures purged successfully.');
    } catch (cleanupErr) {
      console.error('[Cleanup Warning] Error during fixture purge:', cleanupErr.message);
    }
  }

  const passedCount = auditReport.checks.filter((c) => c.passed).length;
  const totalCount = auditReport.checks.length;
  console.log(`\n=======================================================`);
  console.log(`Audit Summary: ${passedCount}/${totalCount} checks passed.`);
  console.log(`=======================================================\n`);

  if (passedCount !== totalCount) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runTask93BAudit();
