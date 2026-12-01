import pool from '../src/config/database.js';
import { hashPassword } from '../src/utils/password.js';
import { NotificationService } from '../src/services/notification.service.js';

async function seedE2E() {
  console.log('Seeding Task 17.4 Browser E2E Test Accounts & Notifications...');

  const passwordHash = await hashPassword('TestPass@123');

  // 1. Ensure test department
  const [deptRows] = await pool.query(`SELECT id FROM departments WHERE department_name = 'Computer Science & Engineering'`);
  let deptId;
  if (deptRows.length > 0) {
    deptId = deptRows[0].id;
  } else {
    const [res] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES ('Computer Science & Engineering', 'CSE Department', 1)`
    );
    deptId = res.insertId;
  }

  // Roles
  const [roles] = await pool.query(`SELECT id, role_name FROM roles`);
  const studentRoleId = roles.find((r) => r.role_name === 'Student')?.id;
  const staffRoleId = roles.find((r) => r.role_name === 'Staff')?.id;
  const hodRoleId = roles.find((r) => r.role_name === 'Department Head')?.id;
  const adminRoleId = roles.find((r) => r.role_name === 'Administrator')?.id;

  // Upsert users
  async function upsertUser(email, name, roleId, departmentId, studentId = null) {
    const [existing] = await pool.query(`SELECT id FROM users WHERE email = ?`, [email]);
    if (existing.length > 0) {
      await pool.query(
        `UPDATE users SET full_name = ?, password_hash = ?, role_id = ?, department_id = ?, student_identifier = ?, is_active = 1 WHERE id = ?`,
        [name, passwordHash, roleId, departmentId, studentId, existing[0].id]
      );
      return existing[0].id;
    } else {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [name, email, passwordHash, roleId, departmentId, studentId]
      );
      return res.insertId;
    }
  }

  const studentId = await upsertUser('1bi24cs001@campus.edu', 'Priya Sharma', studentRoleId, deptId, '1BI24CS001');
  const staffId = await upsertUser('staff.e2e@campus.edu', 'Prof. Ramesh Rao', staffRoleId, deptId);
  const hodId = await upsertUser('hod.e2e@campus.edu', 'Dr. Anand Kumar', hodRoleId, deptId);
  const adminId = await upsertUser('admin.e2e@campus.edu', 'Campus Admin', adminRoleId, null);

  await pool.query(`UPDATE departments SET department_head_id = ? WHERE id = ?`, [hodId, deptId]);

  console.log(`E2E Users: Student=${studentId}, Staff=${staffId}, HOD=${hodId}, Admin=${adminId}`);

  // Create or retrieve a sample complaint for navigation testing
  const [compRows] = await pool.query(`SELECT id, complaint_code FROM complaints WHERE complaint_code = 'CLR-2026-0046' LIMIT 1`);
  let sampleComplaintId, sampleComplaintCode;
  if (compRows.length > 0) {
    sampleComplaintId = compRows[0].id;
    sampleComplaintCode = compRows[0].complaint_code;
    await pool.query(`UPDATE complaints SET student_id = ? WHERE id = ?`, [studentId, sampleComplaintId]);
  } else {
    const code = 'CLR-2026-0046';
    const [res] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, priority_score, priority_level, status)
       VALUES (?, ?, 1, ?, 'Computer Lab 2 System Failure', 'Workstations 12 to 18 fail to boot OS image.', 'Lab 2, 2nd Floor', 'high', 75, 'high', 'in_progress')`,
      [code, studentId, deptId]
    );
    sampleComplaintId = res.insertId;
    sampleComplaintCode = code;
  }

  // Clear existing notifications for these test accounts so counts are exact
  await pool.query(`DELETE FROM notifications WHERE recipient_user_id IN (?, ?, ?, ?)`, [studentId, staffId, hodId, adminId]);

  // Seed Student Notifications (4 unread)
  await NotificationService.createNotification({
    recipient_user_id: studentId,
    complaint_id: sampleComplaintId,
    notification_type: 'complaint_submitted',
    title: 'Complaint Submitted Successfully',
    message: `Your complaint ${sampleComplaintCode} has been logged and assigned to CSE Department.`
  });
  await NotificationService.createNotification({
    recipient_user_id: studentId,
    complaint_id: sampleComplaintId,
    notification_type: 'complaint_assigned',
    title: 'Faculty Assigned',
    message: `${sampleComplaintCode} assigned to Prof. Ramesh Rao for investigation.`
  });
  await NotificationService.createNotification({
    recipient_user_id: studentId,
    complaint_id: sampleComplaintId,
    notification_type: 'extension_approved',
    title: 'Deadline Extension Approved',
    message: `Deadline extended by 2 days for ${sampleComplaintCode}.`
  });
  await NotificationService.createNotification({
    recipient_user_id: studentId,
    complaint_id: sampleComplaintId,
    notification_type: 'resolution_submitted',
    title: 'Resolution Submitted for Review',
    message: `Faculty submitted resolution for ${sampleComplaintCode}. Please inspect and verify.`
  });

  // Seed Staff Notifications (3 unread)
  await NotificationService.createNotification({
    recipient_user_id: staffId,
    complaint_id: sampleComplaintId,
    notification_type: 'complaint_assigned',
    title: 'New Complaint Assignment',
    message: `You have been assigned to complaint ${sampleComplaintCode}: Computer Lab 2 System Failure.`
  });
  await NotificationService.createNotification({
    recipient_user_id: staffId,
    complaint_id: sampleComplaintId,
    notification_type: 'commitment_created',
    title: 'Commitment Assigned to You',
    message: `Commitment logged for ${sampleComplaintCode}. Please complete action before deadline.`
  });
  await NotificationService.createNotification({
    recipient_user_id: staffId,
    complaint_id: sampleComplaintId,
    notification_type: 'resolution_accepted',
    title: 'Resolution Accepted by Student',
    message: `Student verified and accepted resolution for ${sampleComplaintCode}. Complaint is closed.`
  });

  // Seed HOD Notifications (3 unread)
  await NotificationService.createNotification({
    recipient_user_id: hodId,
    complaint_id: sampleComplaintId,
    notification_type: 'complaint_submitted',
    title: 'New Department Complaint',
    message: `A new complaint ${sampleComplaintCode} was submitted under Computer Science & Engineering.`
  });
  await NotificationService.createNotification({
    recipient_user_id: hodId,
    complaint_id: sampleComplaintId,
    notification_type: 'extension_requested',
    title: 'Deadline Extension Requested',
    message: `Prof. Ramesh Rao requested a deadline extension on ${sampleComplaintCode}.`
  });
  await NotificationService.createNotification({
    recipient_user_id: hodId,
    complaint_id: sampleComplaintId,
    notification_type: 'resolution_submitted',
    title: 'Resolution Submitted for Review',
    message: `Resolution submitted by faculty for ${sampleComplaintCode}. Awaiting student verification.`
  });

  // Seed Admin Notifications (2 unread, 1 read)
  const aNotif1 = await NotificationService.createNotification({
    recipient_user_id: adminId,
    complaint_id: sampleComplaintId,
    notification_type: 'complaint_submitted',
    title: 'High-priority complaint alert',
    message: `Complaint ${sampleComplaintCode} requires immediate administrative verification.`
  });
  const aNotif2 = await NotificationService.createNotification({
    recipient_user_id: adminId,
    complaint_id: sampleComplaintId,
    notification_type: 'system_alert',
    title: 'System Health Check',
    message: 'Scheduled automated database audit completed with zero errors.'
  });
  const aNotif3 = await NotificationService.createNotification({
    recipient_user_id: adminId,
    complaint_id: sampleComplaintId,
    notification_type: 'system_alert',
    title: 'Backup Archive Generated',
    message: 'System database archive generated successfully.'
  });
  // Mark third as read for admin
  await NotificationService.markAsRead(aNotif3.id, adminId);

  console.log('Seeding complete! Credentials for browser testing:');
  console.log('  Student: student.e2e@campus.edu / TestPass@123 (4 unread)');
  console.log('  Staff:   staff.e2e@campus.edu   / TestPass@123 (3 unread)');
  console.log('  HOD:     hod.e2e@campus.edu     / TestPass@123 (3 unread)');
  console.log('  Admin:   admin.e2e@campus.edu   / TestPass@123 (2 unread, 1 read)\n');

  await pool.end();
}

seedE2E().catch((e) => {
  console.error(e);
  process.exit(1);
});
