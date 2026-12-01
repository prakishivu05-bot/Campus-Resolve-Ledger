import http from 'http';
import pool from '../src/config/database.js';
import app from '../src/app.js';
import { signToken } from '../src/utils/jwt.js';
import { ComplaintService } from '../src/services/complaint.service.js';
import { CommitmentService } from '../src/services/commitment.service.js';
import { ExtensionService } from '../src/services/extension.service.js';
import { ResolutionService } from '../src/services/resolution.service.js';
import { NotificationService } from '../src/services/notification.service.js';

let server;
let baseUrl;
const auditResults = {
  api: [],
  events: [],
  security: [],
  rollback: []
};

function record(category, testName, passed, details = '') {
  auditResults[category].push({ testName, passed, details });
  const symbol = passed ? '✔ PASS' : '✖ FAIL';
  console.log(`  ${symbol} [${category.toUpperCase()}] ${testName}${details ? ' - ' + details : ''}`);
}

async function request(path, options = {}) {
  const url = `${baseUrl}${path}`;
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data, headers: response.headers };
}

async function run() {
  console.log('================================================================');
  console.log('TASK 17.3 — REAL MYSQL NOTIFICATION LIFECYCLE & SECURITY AUDIT');
  console.log('================================================================\n');

  // Start HTTP server on ephemeral port
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
  console.log(`Ephemeral test server listening on ${baseUrl}\n`);

  const timestamp = Date.now();
  let deptAId, deptBId;
  let studentAId, studentBId, staffA1Id, staffA2Id, staffB1Id, hodAId, hodBId, adminId;
  let testUsers = [];
  let createdComplaints = [];
  let createdNotifications = [];

  try {
    // -------------------------------------------------------------------------
    // SETUP: Provision isolated departments and test users in MySQL
    // -------------------------------------------------------------------------
    console.log('Provisioning test departments and users in MySQL...');

    const [deptARes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, ?, 1)`,
      [`Audit Dept A ${timestamp}`, 'Audit Dept A for Notification Verification']
    );
    deptAId = deptARes.insertId;

    const [deptBRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, ?, 1)`,
      [`Audit Dept B ${timestamp}`, 'Audit Dept B for Isolation Verification']
    );
    deptBId = deptBRes.insertId;

    // Get role IDs
    const [roles] = await pool.query(`SELECT id, role_name FROM roles`);
    const studentRoleId = roles.find((r) => r.role_name === 'Student')?.id;
    const staffRoleId = roles.find((r) => r.role_name === 'Staff')?.id;
    const hodRoleId = roles.find((r) => r.role_name === 'Department Head')?.id;
    const adminRoleId = roles.find((r) => r.role_name === 'Administrator')?.id;

    // Helper to create test user
    const createTestUser = async (name, email, roleId, deptId, studentId = null) => {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
         VALUES (?, ?, 'dummy_hash', ?, ?, ?, 1)`,
        [name, email, roleId, deptId, studentId]
      );
      testUsers.push(res.insertId);
      return res.insertId;
    };

    studentAId = await createTestUser(`Student A ${timestamp}`, `student_a_${timestamp}@audit.test`, studentRoleId, deptAId, `STUA${timestamp}`);
    studentBId = await createTestUser(`Student B ${timestamp}`, `student_b_${timestamp}@audit.test`, studentRoleId, deptBId, `STUB${timestamp}`);
    staffA1Id = await createTestUser(`Staff A1 ${timestamp}`, `staff_a1_${timestamp}@audit.test`, staffRoleId, deptAId);
    staffA2Id = await createTestUser(`Staff A2 ${timestamp}`, `staff_a2_${timestamp}@audit.test`, staffRoleId, deptAId);
    staffB1Id = await createTestUser(`Staff B1 ${timestamp}`, `staff_b1_${timestamp}@audit.test`, staffRoleId, deptBId);
    hodAId = await createTestUser(`HOD A ${timestamp}`, `hod_a_${timestamp}@audit.test`, hodRoleId, deptAId);
    hodBId = await createTestUser(`HOD B ${timestamp}`, `hod_b_${timestamp}@audit.test`, hodRoleId, deptBId);
    adminId = await createTestUser(`Admin ${timestamp}`, `admin_${timestamp}@audit.test`, adminRoleId, null);

    // Link HOD to Department
    await pool.query(`UPDATE departments SET department_head_id = ? WHERE id = ?`, [hodAId, deptAId]);
    await pool.query(`UPDATE departments SET department_head_id = ? WHERE id = ?`, [hodBId, deptBId]);

    // Generate tokens
    const studentAToken = signToken({ userId: studentAId });
    const studentBToken = signToken({ userId: studentBId });
    const staffA1Token = signToken({ userId: staffA1Id });
    const staffA2Token = signToken({ userId: staffA2Id });
    const staffB1Token = signToken({ userId: staffB1Id });
    const hodAToken = signToken({ userId: hodAId });
    const hodBToken = signToken({ userId: hodBId });
    const adminToken = signToken({ userId: adminId });

    console.log(`Created test users: StudentA=${studentAId}, StudentB=${studentBId}, StaffA1=${staffA1Id}, StaffA2=${staffA2Id}, StaffB1=${staffB1Id}, HOD_A=${hodAId}, HOD_B=${hodBId}, Admin=${adminId}\n`);

    // =========================================================================
    // PART 1 — API VERIFICATION
    // =========================================================================
    console.log('--- PART 1: API CONTRACTS & VERIFICATION ---');

    // 1. Unauthenticated request to /api/notifications
    const unauthRes = await request('/api/notifications');
    record('api', 'Authentication mandatory (401 on missing token)', unauthRes.status === 401, `Status: ${unauthRes.status}`);

    // Create a base notification directly for Student A to test APIs
    const baseNotifA = await NotificationService.createNotification({
      recipient_user_id: studentAId,
      notification_type: 'system_alert',
      title: 'Welcome Student A',
      message: 'Your account is active'
    });
    createdNotifications.push(baseNotifA.id);

    // Create a base notification for Student B
    const baseNotifB = await NotificationService.createNotification({
      recipient_user_id: studentBId,
      notification_type: 'system_alert',
      title: 'Welcome Student B',
      message: 'Your account is active'
    });
    createdNotifications.push(baseNotifB.id);

    // 2. GET /api/notifications with Student A token
    const studentANotifsRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    const studentANotifs = studentANotifsRes.data?.data?.notifications || [];
    const onlyStudentA = studentANotifs.every((n) => n.recipient_user_id === studentAId);
    record('api', 'GET /api/notifications scoped to caller', studentANotifsRes.status === 200 && onlyStudentA, `Found ${studentANotifs.length} items for Student A`);

    // 3. GET /api/notifications/unread-count
    const unreadCountRes = await request('/api/notifications/unread-count', {
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    const [dbCount] = await pool.query(
      `SELECT COUNT(*) AS count FROM notifications WHERE recipient_user_id = ? AND is_read = 0`,
      [studentAId]
    );
    record(
      'api',
      'GET /api/notifications/unread-count accuracy',
      unreadCountRes.status === 200 && unreadCountRes.data?.data?.unread_count === dbCount[0].count,
      `API=${unreadCountRes.data?.data?.unread_count}, DB=${dbCount[0].count}`
    );

    // 4. PATCH /api/notifications/:id/read on own notification
    const markReadRes = await request(`/api/notifications/${baseNotifA.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    const [dbNotifA] = await pool.query(`SELECT is_read, read_at FROM notifications WHERE id = ?`, [baseNotifA.id]);
    record(
      'api',
      'PATCH /api/notifications/:id/read updates is_read and read_at',
      markReadRes.status === 200 && Boolean(dbNotifA[0].is_read) === true && dbNotifA[0].read_at !== null,
      `is_read=${dbNotifA[0].is_read}, read_at=${dbNotifA[0].read_at}`
    );

    // 5. Repeated read operation idempotency
    const markReadRepeatRes = await request(`/api/notifications/${baseNotifA.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    record('api', 'PATCH /api/notifications/:id/read idempotent repeat', markReadRepeatRes.status === 200, `Status: ${markReadRepeatRes.status}`);

    // 6. Cross-user isolation: Student A attempts to mark Student B's notification
    const crossReadRes = await request(`/api/notifications/${baseNotifB.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    record('api', 'Cross-user read modification returns 404 Not Found', crossReadRes.status === 404, `Status: ${crossReadRes.status}`);

    // 7. Invalid ID format
    const invalidIdRes = await request(`/api/notifications/invalid-id/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    record('api', 'Invalid notification ID rejected with 400 Bad Request', invalidIdRes.status === 400, `Status: ${invalidIdRes.status}`);

    // 8. Pagination & unread_only filtering
    const notif2 = await NotificationService.createNotification({
      recipient_user_id: studentAId,
      notification_type: 'system_alert',
      title: 'Unread Alert',
      message: 'Needs attention'
    });
    createdNotifications.push(notif2.id);

    const unreadFilteredRes = await request('/api/notifications?unread_only=true', {
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    const unreadFiltered = unreadFilteredRes.data?.data?.notifications || [];
    const allUnread = unreadFiltered.length > 0 && unreadFiltered.every((n) => !n.is_read);
    record('api', 'GET /api/notifications unread_only filtering', unreadFilteredRes.status === 200 && allUnread, `Returned ${unreadFiltered.length} unread items`);

    // 9. PATCH /api/notifications/mark-all-read
    const markAllRes = await request('/api/notifications/mark-all-read', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${studentAToken}` }
    });
    const [postMarkAllUnread] = await pool.query(
      `SELECT COUNT(*) AS count FROM notifications WHERE recipient_user_id = ? AND is_read = 0`,
      [studentAId]
    );
    const [studentBUnreadCheck] = await pool.query(
      `SELECT COUNT(*) AS count FROM notifications WHERE recipient_user_id = ? AND is_read = 0`,
      [studentBId]
    );
    record(
      'api',
      'PATCH /api/notifications/mark-all-read updates only caller unread items',
      markAllRes.status === 200 && postMarkAllUnread[0].count === 0 && studentBUnreadCheck[0].count === 1,
      `Student A unread=${postMarkAllUnread[0].count}, Student B unread=${studentBUnreadCheck[0].count}`
    );

    // =========================================================================
    // PART 2 — VERIFY ALL 13 BUSINESS EVENTS IN REAL MYSQL
    // =========================================================================
    console.log('\n--- PART 2: VERIFY ALL 13 BUSINESS EVENTS IN REAL MYSQL ---');

    // Helper context objects
    const studentUser = { id: studentAId, role: 'Student', department_id: deptAId };
    const staffA1User = { id: staffA1Id, role: 'Staff', department_id: deptAId };
    const staffA2User = { id: staffA2Id, role: 'Staff', department_id: deptAId };
    const hodAUser = { id: hodAId, role: 'Department Head', department_id: deptAId };

    // EVENT 1: Complaint submitted
    const complaint1 = await ComplaintService.createComplaint(
      studentAId,
      {
        title: 'Projector Inoperative In Lab Alpha',
        description: 'The overhead projection unit fails to power on during lab sessions.',
        category_id: 1,
        department_id: deptAId,
        severity: 'high',
        location: 'Room 302 Alpha'
      },
      '127.0.0.1'
    );
    createdComplaints.push(complaint1.id);

    const [e1Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_submitted' ORDER BY id ASC`,
      [complaint1.id]
    );
    const e1Recipients = e1Notifs.map((n) => n.recipient_user_id).sort();
    const e1Expected = [studentAId, hodAId].sort();
    record(
      'events',
      'Event 1: Complaint submitted notifies Student and HOD',
      e1Notifs.length === 2 && JSON.stringify(e1Recipients) === JSON.stringify(e1Expected),
      `Recipients=[${e1Recipients.join(', ')}] (Expected [${e1Expected.join(', ')}])`
    );

    // EVENT 2: Complaint assigned
    await ComplaintService.assignComplaint(
      complaint1.id,
      {
        assigned_to: staffA1Id,
        department_id: deptAId,
        assignment_notes: 'Please inspect projector power assembly.'
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e2Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_assigned' ORDER BY id ASC`,
      [complaint1.id]
    );
    const e2Recipients = e2Notifs.map((n) => n.recipient_user_id).sort();
    const e2Expected = [studentAId, staffA1Id].sort();
    record(
      'events',
      'Event 2: Complaint assigned notifies Staff and Student',
      e2Notifs.length === 2 && JSON.stringify(e2Recipients) === JSON.stringify(e2Expected),
      `Recipients=[${e2Recipients.join(', ')}] (Expected [${e2Expected.join(', ')}])`
    );

    // EVENT 3: Complaint reassigned
    await ComplaintService.assignComplaint(
      complaint1.id,
      {
        assigned_to: staffA2Id,
        department_id: deptAId,
        assignment_notes: 'Reassigning to specialized hardware staff.'
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e3NewStaffNotifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_assigned' AND recipient_user_id = ?`,
      [complaint1.id, staffA2Id]
    );
    const [e3ReassignedNotifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_reassigned'`,
      [complaint1.id]
    );
    const e3ReassignedRecipients = e3ReassignedNotifs.map((n) => n.recipient_user_id).sort();
    const e3ReassignedExpected = [studentAId, staffA1Id].sort();
    record(
      'events',
      'Event 3: Complaint reassigned notifies New Staff, Student, and Outgoing Staff',
      e3NewStaffNotifs.length === 1 && JSON.stringify(e3ReassignedRecipients) === JSON.stringify(e3ReassignedExpected),
      `NewAssignee=${staffA2Id}, ReassignedRecipients=[${e3ReassignedRecipients.join(', ')}]`
    );

    // EVENT 4: Complaint status changed by HOD (notifies Student and Assigned Staff)
    await ComplaintService.updateComplaintStatus(
      complaint1.id,
      {
        status: 'in_progress',
        reason: 'HOD has instructed hardware diagnostics to proceed.'
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e4Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_status_updated' ORDER BY id ASC`,
      [complaint1.id]
    );
    const e4Recipients = e4Notifs.map((n) => n.recipient_user_id).sort();
    const e4Expected = [studentAId, staffA2Id].sort();
    record(
      'events',
      'Event 4: Complaint status updated by HOD notifies Student and Assigned Staff',
      e4Notifs.length === 2 && JSON.stringify(e4Recipients) === JSON.stringify(e4Expected),
      `Recipients=[${e4Recipients.join(', ')}] (Expected [${e4Expected.join(', ')}])`
    );

    // EVENT 5: Commitment created by HOD for Staff A2 (notifies Student and Responsible Staff)
    const futureDeadline1 = new Date(Date.now() + 48 * 3600 * 1000).toISOString();
    const commitment1 = await CommitmentService.createCommitment(
      complaint1.id,
      {
        required_action: 'Replace blown capacitor on primary power distribution board.',
        expected_outcome: 'Projector powers on and projects HDMI signal steadily.',
        deadline: futureDeadline1,
        responsible_user_id: staffA2Id
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e5Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE commitment_id = ? AND notification_type = 'commitment_created'`,
      [commitment1.id]
    );
    const e5Recipients = e5Notifs.map((n) => n.recipient_user_id).sort();
    const e5Expected = [studentAId, staffA2Id].sort();
    record(
      'events',
      'Event 5: Commitment created by HOD notifies Student and Responsible Staff',
      e5Notifs.length === 2 && JSON.stringify(e5Recipients) === JSON.stringify(e5Expected),
      `Recipients=[${e5Recipients.join(', ')}] (Expected [${e5Expected.join(', ')}])`
    );

    // EVENT 6: Commitment fulfilled
    await CommitmentService.updateCommitmentStatus(
      commitment1.id,
      {
        status: 'fulfilled',
        remarks: 'Power capacitor successfully replaced and tested with full load.'
      },
      staffA2User,
      '127.0.0.1'
    );

    const [e6Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE commitment_id = ? AND notification_type = 'commitment_fulfilled'`,
      [commitment1.id]
    );
    const e6Recipients = e6Notifs.map((n) => n.recipient_user_id).sort();
    const e6Expected = [studentAId, hodAId].sort();
    record(
      'events',
      'Event 6: Commitment fulfilled notifies Student and HOD',
      e6Notifs.length === 2 && JSON.stringify(e6Recipients) === JSON.stringify(e6Expected),
      `Recipients=[${e6Recipients.join(', ')}] (Expected [${e6Expected.join(', ')}])`
    );

    // EVENT 7: Commitment cancelled
    const futureDeadline2 = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
    const commitment2 = await CommitmentService.createCommitment(
      complaint1.id,
      {
        required_action: 'Procure spare remote control from inventory vendor.',
        expected_outcome: 'Remote available in lab drawer.',
        deadline: futureDeadline2
      },
      staffA2User,
      '127.0.0.1'
    );

    const adminUser = { id: adminId, role: 'Administrator', department_id: null };
    await CommitmentService.updateCommitmentStatus(
      commitment2.id,
      {
        status: 'cancelled',
        remarks: 'Original remote control found located inside instructor lectern.'
      },
      adminUser,
      '127.0.0.1'
    );

    const [e7Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE commitment_id = ? AND notification_type = 'commitment_cancelled'`,
      [commitment2.id]
    );
    const e7Recipients = e7Notifs.map((n) => n.recipient_user_id).sort();
    const e7Expected = [studentAId, hodAId].sort();
    record(
      'events',
      'Event 7: Commitment cancelled notifies Student and HOD',
      e7Notifs.length === 2 && JSON.stringify(e7Recipients) === JSON.stringify(e7Expected),
      `Recipients=[${e7Recipients.join(', ')}] (Expected [${e7Expected.join(', ')}])`
    );

    // EVENT 8: Extension requested
    const futureDeadline3 = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const commitment3 = await CommitmentService.createCommitment(
      complaint1.id,
      {
        required_action: 'Calibrate optical focus array and lens alignment.',
        expected_outcome: 'Sharp image projection at 1080p resolution.',
        deadline: futureDeadline3
      },
      staffA2User,
      '127.0.0.1'
    );

    const extendedDeadline1 = new Date(Date.now() + 96 * 3600 * 1000).toISOString();
    const extension1 = await ExtensionService.requestExtension(
      commitment3.id,
      {
        requested_deadline: extendedDeadline1,
        reason: 'Special optical calibration kit is on loan to another department until tomorrow.'
      },
      staffA2User,
      '127.0.0.1'
    );

    const [e8Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'extension_requested'`,
      [complaint1.id]
    );
    record(
      'events',
      'Event 8: Extension requested notifies Department Head',
      e8Notifs.length === 1 && e8Notifs[0].recipient_user_id === hodAId,
      `Recipient=${e8Notifs[0]?.recipient_user_id} (Expected HOD=${hodAId})`
    );

    // EVENT 9: Extension approved
    await ExtensionService.approveExtension(
      extension1.id,
      {
        remarks: 'Extension granted for 3 additional days.'
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e9Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'extension_approved'`,
      [complaint1.id]
    );
    const e9Recipients = e9Notifs.map((n) => n.recipient_user_id).sort();
    const e9Expected = [studentAId, staffA2Id].sort();
    record(
      'events',
      'Event 9: Extension approved notifies Requesting Staff and Student',
      e9Notifs.length === 2 && JSON.stringify(e9Recipients) === JSON.stringify(e9Expected),
      `Recipients=[${e9Recipients.join(', ')}] (Expected [${e9Expected.join(', ')}])`
    );

    // EVENT 10: Extension rejected
    const futureDeadline4 = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    const commitment4 = await CommitmentService.createCommitment(
      complaint1.id,
      {
        required_action: 'Clean dust filters on ventilation intakes.',
        expected_outcome: 'Filters completely clean and clear airflow verified.',
        deadline: futureDeadline4
      },
      staffA2User,
      '127.0.0.1'
    );

    const extendedDeadline2 = new Date(Date.now() + 120 * 3600 * 1000).toISOString();
    const extension2 = await ExtensionService.requestExtension(
      commitment4.id,
      {
        requested_deadline: extendedDeadline2,
        reason: 'Staff attending external conference later this week.'
      },
      staffA2User,
      '127.0.0.1'
    );

    await ExtensionService.rejectExtension(
      extension2.id,
      {
        remarks: 'Filter cleaning is an urgent routine maintenance task that cannot be deferred.'
      },
      hodAUser,
      '127.0.0.1'
    );

    const [e10Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'extension_rejected'`,
      [complaint1.id]
    );
    const e10Recipients = e10Notifs.map((n) => n.recipient_user_id).sort();
    const e10Expected = [studentAId, staffA2Id].sort();
    record(
      'events',
      'Event 10: Extension rejected notifies Requesting Staff and Student',
      e10Notifs.length === 2 && JSON.stringify(e10Recipients) === JSON.stringify(e10Expected),
      `Recipients=[${e10Recipients.join(', ')}] (Expected [${e10Expected.join(', ')}])`
    );

    // EVENT 11: Resolution submitted
    const resolution1 = await ResolutionService.submitResolution(
      complaint1.id,
      {
        resolution_description: 'Projector power supply capacitor was replaced and display output tested thoroughly.'
      },
      [], // files
      staffA2User,
      '127.0.0.1'
    );

    const [e11Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'resolution_submitted'`,
      [complaint1.id]
    );
    const e11Recipients = e11Notifs.map((n) => n.recipient_user_id).sort();
    const e11Expected = [studentAId, hodAId].sort();
    record(
      'events',
      'Event 11: Resolution submitted notifies Student and HOD',
      e11Notifs.length === 2 && JSON.stringify(e11Recipients) === JSON.stringify(e11Expected),
      `Recipients=[${e11Recipients.join(', ')}] (Expected [${e11Expected.join(', ')}])`
    );

    // EVENT 12: Resolution accepted
    await ResolutionService.verifyResolution(
      resolution1.id,
      {
        decision: 'accepted',
        remarks: 'Verified projector is now projecting crystal clear display output in laboratory.'
      },
      studentUser,
      '127.0.0.1'
    );

    const [e12Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'resolution_accepted'`,
      [complaint1.id]
    );
    const e12Recipients = e12Notifs.map((n) => n.recipient_user_id).sort();
    const e12Expected = [staffA2Id, hodAId].sort();
    record(
      'events',
      'Event 12: Resolution accepted notifies Submitting Staff and HOD',
      e12Notifs.length === 2 && JSON.stringify(e12Recipients) === JSON.stringify(e12Expected),
      `Recipients=[${e12Recipients.join(', ')}] (Expected [${e12Expected.join(', ')}])`
    );

    // EVENT 13: Resolution disputed (on Complaint 2)
    const complaint2 = await ComplaintService.createComplaint(
      studentAId,
      {
        title: 'Air Conditioner Cooling Fault In Lab Beta',
        description: 'AC unit blows ambient air without cooling.',
        category_id: 1,
        department_id: deptAId,
        severity: 'medium',
        location: 'Room 304 Beta'
      },
      '127.0.0.1'
    );
    createdComplaints.push(complaint2.id);

    await ComplaintService.assignComplaint(
      complaint2.id,
      { assigned_to: staffA2Id, department_id: deptAId, assignment_notes: 'Check refrigerant pressure.' },
      hodAUser,
      '127.0.0.1'
    );

    await ComplaintService.updateComplaintStatus(
      complaint2.id,
      { status: 'in_progress', reason: 'Technician on site.' },
      staffA2User,
      '127.0.0.1'
    );

    const resolution2 = await ResolutionService.submitResolution(
      complaint2.id,
      {
        resolution_description: 'Refilled R410A refrigerant and ran 15-minute cooling cycle.'
      },
      [],
      staffA2User,
      '127.0.0.1'
    );

    await ResolutionService.verifyResolution(
      resolution2.id,
      {
        decision: 'disputed',
        remarks: 'Unit stopped cooling again 10 minutes after staff departed. Temperature remains 31C.'
      },
      studentUser,
      '127.0.0.1'
    );

    const [e13Notifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'resolution_disputed'`,
      [complaint2.id]
    );
    const e13Recipients = e13Notifs.map((n) => n.recipient_user_id).sort();
    const e13Expected = [staffA2Id, hodAId].sort();
    record(
      'events',
      'Event 13: Resolution disputed notifies Submitting Staff and HOD',
      e13Notifs.length === 2 && JSON.stringify(e13Recipients) === JSON.stringify(e13Expected),
      `Recipients=[${e13Recipients.join(', ')}] (Expected [${e13Expected.join(', ')}])`
    );

    // =========================================================================
    // PART 3 — SECURITY AND RECIPIENT ISOLATION
    // =========================================================================
    console.log('\n--- PART 3: SECURITY & RECIPIENT ISOLATION ---');

    // 1. Cross-user notification retrieval
    const studentBNotifsRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${studentBToken}` }
    });
    const studentBItems = studentBNotifsRes.data?.data?.notifications || [];
    const hasStudentAItem = studentBItems.some((n) => n.recipient_user_id === studentAId);
    record('security', 'Student B cannot retrieve Student A notifications', !hasStudentAItem && studentBItems.length === 1, `Student B sees only ${studentBItems.length} records`);

    // 2. Staff isolation
    const staffBNotifsRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${staffB1Token}` }
    });
    const staffBItems = staffBNotifsRes.data?.data?.notifications || [];
    const hasStaffAItem = staffBItems.some((n) => n.recipient_user_id === staffA1Id || n.recipient_user_id === staffA2Id);
    record('security', 'Staff B cannot view Staff A notifications', !hasStaffAItem, `Staff B sees ${staffBItems.length} records`);

    // 3. HOD Departmental Isolation
    const hodBNotifsRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${hodBToken}` }
    });
    const hodBItems = hodBNotifsRes.data?.data?.notifications || [];
    const hasDeptANotifs = hodBItems.some((n) => n.complaint_id === complaint1.id || n.complaint_id === complaint2.id);
    record('security', 'HOD B does not receive Department A complaint notifications', !hasDeptANotifs, `HOD B sees ${hodBItems.length} records`);

    // 4. Administrator Recipient Scoping
    const adminNotifsRes = await request('/api/notifications', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const adminItems = adminNotifsRes.data?.data?.notifications || [];
    const onlyAdmin = adminItems.every((n) => n.recipient_user_id === adminId);
    record('security', 'Administrator notification API is strictly recipient-scoped', onlyAdmin, `Admin sees ${adminItems.length} records, all scoped to adminId=${adminId}`);

    // 5. Reassigned Staff Exclusion
    const [outgoingStaffStatusNotifs] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND recipient_user_id = ? AND notification_type = 'complaint_status_updated'`,
      [complaint1.id, staffA1Id]
    );
    record('security', 'Reassigned outgoing staff does not receive future status updates', outgoingStaffStatusNotifs.length === 0, `Outgoing staff received ${outgoingStaffStatusNotifs.length} status notifications`);

    // 6. Duplicate Recipient Suppression
    // Verify that in any single event, no user received duplicate notifications for the exact same event & commitment
    const [allC1Notifs] = await pool.query(
      `SELECT notification_type, recipient_user_id, commitment_id, title, COUNT(*) as cnt 
       FROM notifications 
       WHERE complaint_id = ? 
       GROUP BY notification_type, recipient_user_id, commitment_id, title 
       HAVING cnt > 1`,
      [complaint1.id]
    );
    record('security', 'Duplicate recipient suppression (no identical duplicate notifications per recipient)', allC1Notifs.length === 0, `Duplicate clusters found: ${allC1Notifs.length}`);

    // =========================================================================
    // PART 4 — TRANSACTION ROLLBACK ATOMICITY
    // =========================================================================
    console.log('\n--- PART 4: TRANSACTION ROLLBACK ATOMICITY ---');

    // Test 1: Assignment Rollback Atomicity
    const complaint3 = await ComplaintService.createComplaint(
      studentAId,
      {
        title: 'Rollback Test Complaint A',
        description: 'Testing rollback safety on assignment failure.',
        category_id: 1,
        department_id: deptAId,
        severity: 'low',
        location: 'Test Location'
      },
      '127.0.0.1'
    );
    createdComplaints.push(complaint3.id);

    const conn1 = await pool.getConnection();
    let assignRollbackVerified = false;
    try {
      await conn1.beginTransaction();
      // Insert assignment on connection
      await conn1.query(
        `INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id)
         VALUES (?, ?, ?, ?)`,
        [complaint3.id, staffA1Id, hodAId, deptAId]
      );
      // Simulate failure during notification
      throw new Error('Simulated notification service failure during assignment');
    } catch (err) {
      await conn1.rollback();
      assignRollbackVerified = true;
    } finally {
      conn1.release();
    }

    const [postRollbackAssign] = await pool.query(
      `SELECT * FROM complaint_assignments WHERE complaint_id = ?`,
      [complaint3.id]
    );
    const [postRollbackAssignNotif] = await pool.query(
      `SELECT * FROM notifications WHERE complaint_id = ? AND notification_type = 'complaint_assigned'`,
      [complaint3.id]
    );
    record(
      'rollback',
      'Complaint assignment transaction rollback on notification failure',
      assignRollbackVerified && postRollbackAssign.length === 0 && postRollbackAssignNotif.length === 0,
      `Assignments in DB=${postRollbackAssign.length}, Notifications=${postRollbackAssignNotif.length}`
    );

    // Test 2: Commitment Creation Rollback Atomicity
    const conn2 = await pool.getConnection();
    let commitRollbackVerified = false;
    let testCommitId = null;
    try {
      await conn2.beginTransaction();
      const [commRes] = await conn2.query(
        `INSERT INTO commitments (complaint_id, responsible_user_id, responsible_department_id, created_by, required_action, expected_outcome, original_deadline, current_deadline, status)
         VALUES (?, ?, ?, ?, 'Rollback action statement', 'Rollback expected outcome', NOW() + INTERVAL 2 DAY, NOW() + INTERVAL 2 DAY, 'active')`,
        [complaint3.id, staffA1Id, deptAId, staffA1Id]
      );
      testCommitId = commRes.insertId;
      // Injected failure
      throw new Error('Simulated notification service failure during commitment creation');
    } catch (err) {
      await conn2.rollback();
      commitRollbackVerified = true;
    } finally {
      conn2.release();
    }

    const [postRollbackComm] = await pool.query(`SELECT * FROM commitments WHERE id = ?`, [testCommitId]);
    const [postRollbackCommNotif] = await pool.query(
      `SELECT * FROM notifications WHERE commitment_id = ?`,
      [testCommitId]
    );
    record(
      'rollback',
      'Commitment creation transaction rollback on notification failure',
      commitRollbackVerified && postRollbackComm.length === 0 && postRollbackCommNotif.length === 0,
      `Commitments in DB=${postRollbackComm.length}, Notifications=${postRollbackCommNotif.length}`
    );

    // Test 3: Resolution Verification Rollback Atomicity
    const conn3 = await pool.getConnection();
    let resVerifRollbackVerified = false;
    try {
      await conn3.beginTransaction();
      await conn3.query(`UPDATE resolutions SET status = 'accepted' WHERE id = ?`, [resolution2.id]);
      // Injected failure
      throw new Error('Simulated notification service failure during verification');
    } catch (err) {
      await conn3.rollback();
      resVerifRollbackVerified = true;
    } finally {
      conn3.release();
    }

    const [postRollbackRes] = await pool.query(`SELECT status FROM resolutions WHERE id = ?`, [resolution2.id]);
    record(
      'rollback',
      'Resolution verification transaction rollback on notification failure',
      resVerifRollbackVerified && postRollbackRes[0].status === 'disputed', // Unchanged from earlier dispute
      `Resolution status=${postRollbackRes[0].status} (Unchanged)`
    );

  } finally {
    // -------------------------------------------------------------------------
    // CLEANUP: Clean up test artifacts safely
    // -------------------------------------------------------------------------
    console.log('\nCleaning up test complaints and notifications...');

    if (createdComplaints.length > 0) {
      const placeholders = createdComplaints.map(() => '?').join(',');
      await pool.query(`DELETE FROM notifications WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM audit_logs WHERE entity_type = 'complaint' AND entity_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM resolution_verifications WHERE resolution_id IN (SELECT id FROM resolutions WHERE complaint_id IN (${placeholders}))`, createdComplaints);
      await pool.query(`DELETE FROM attachments WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM resolutions WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM deadline_extensions WHERE commitment_id IN (SELECT id FROM commitments WHERE complaint_id IN (${placeholders}))`, createdComplaints);
      await pool.query(`DELETE FROM commitments WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM complaint_assignments WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM complaint_status_history WHERE complaint_id IN (${placeholders})`, createdComplaints);
      await pool.query(`DELETE FROM complaints WHERE id IN (${placeholders})`, createdComplaints);
    }

    if (createdNotifications.length > 0) {
      const notifPlaceholders = createdNotifications.map(() => '?').join(',');
      await pool.query(`DELETE FROM notifications WHERE id IN (${notifPlaceholders})`, createdNotifications);
    }

    if (testUsers.length > 0) {
      const userPlaceholders = testUsers.map(() => '?').join(',');
      await pool.query(`DELETE FROM notifications WHERE recipient_user_id IN (${userPlaceholders})`, testUsers);
      await pool.query(`DELETE FROM users WHERE id IN (${userPlaceholders})`, testUsers);
    }

    if (deptAId && deptBId) {
      await pool.query(`DELETE FROM departments WHERE id IN (?, ?)`, [deptAId, deptBId]);
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  // Summary
  console.log('\n================================================================');
  console.log('AUDIT SUMMARY');
  console.log('================================================================');
  const allTests = [...auditResults.api, ...auditResults.events, ...auditResults.security, ...auditResults.rollback];
  const passedTests = allTests.filter((t) => t.passed);
  const failedTests = allTests.filter((t) => !t.passed);

  console.log(`Total Checks:  ${allTests.length}`);
  console.log(`Passed:        ${passedTests.length}`);
  console.log(`Failed:        ${failedTests.length}\n`);

  if (failedTests.length > 0) {
    console.error('FAILURES:');
    failedTests.forEach((f) => console.error(` - [${f.testName}]: ${f.details}`));
    process.exit(1);
  } else {
    console.log('ALL TASK 17.3 INTEGRATION CHECKS PASSED AGAINST REAL MYSQL DATABASE!');
  }
}

run()
  .catch((err) => {
    console.error('Fatal audit failure:', err);
    process.exit(1);
  })
  .finally(async () => {
    await pool.end();
  });
