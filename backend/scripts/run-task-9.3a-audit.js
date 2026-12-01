import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { NotificationService } from '../src/services/notification.service.js';

async function runTask93AAudit() {
  console.log('=== Task 9.3A — Notification Core Service & Secure API Audit ===\n');

  // Preflight database verification
  const [dbInfo] = await pool.query('SELECT CURRENT_USER() as cur_user, DATABASE() as cur_db, VERSION() as ver;');
  console.log('[Audit Preflight] Connected as:', dbInfo[0].cur_user);
  console.log('[Audit Preflight] Database:', dbInfo[0].cur_db);
  console.log('[Audit Preflight] MySQL Version:', dbInfo[0].ver);

  let server;
  let baseUrl;
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      console.log(`[Audit Server] Running at: ${baseUrl}`);
      resolve();
    });
  });

  const auditReport = {
    checks: [],
    createdIds: {
      departments: [],
      users: [],
      complaints: [],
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

    // Department
    const [deptRes] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active)
       VALUES (?, 'Test department for 9.3A audit', 1)`,
      [`Audit 9.3A Dept ${timestamp}`]
    );
    const deptId = deptRes.insertId;
    auditReport.createdIds.departments.push(deptId);

    const [cats] = await pool.query('SELECT id FROM categories LIMIT 1;');
    const categoryId = cats[0].id;

    // Test users: User A (Student), User B (Staff)
    async function createTestUser(name, email, roleName) {
      const [res] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, is_active)
         VALUES (?, ?, 'dummy_hash_for_93a_audit', ?, ?, 1)`,
        [name, email, roleMap[roleName], deptId]
      );
      auditReport.createdIds.users.push(res.insertId);
      return { id: res.insertId, name, role: roleName, email };
    }

    const userA = await createTestUser(`User A ${timestamp}`, `user_a_${timestamp}@audit.test`, 'Student');
    const userB = await createTestUser(`User B ${timestamp}`, `user_b_${timestamp}@audit.test`, 'Staff');

    const tokenA = signToken({ userId: userA.id, roleName: 'Student' });
    const tokenB = signToken({ userId: userB.id, roleName: 'Staff' });

    // Test complaint
    const [cRes] = await pool.query(
      `INSERT INTO complaints (complaint_code, student_id, category_id, department_id, title, description, location, severity, status)
       VALUES (?, ?, ?, ?, 'Notification Audit Complaint', 'Testing notification links', 'Hall A', 'medium', 'submitted')`,
      [`AUD-93A-${timestamp}`, userA.id, categoryId, deptId]
    );
    const complaintId = cRes.insertId;
    auditReport.createdIds.complaints.push(complaintId);

    // -------------------------------------------------------------------------
    // 2. SERVICE LEVEL TESTS
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Service Level: Creation, Transactions & Validation ---');

    // 2a. Standalone creation
    const n1 = await NotificationService.createNotification(
      {
        recipient_user_id: userA.id,
        complaint_id: complaintId,
        notification_type: 'complaint_submitted',
        title: 'Complaint Registered',
        message: 'Your complaint has been registered in the ledger.'
      },
      null,
      pool
    );
    auditReport.createdIds.notifications.push(n1.id);
    recordCheck('Standalone createNotification inserts row into MySQL', n1.id > 0 && n1.recipient_user_id === userA.id);

    // 2b. Caller-provided transaction
    const callerConn = await pool.getConnection();
    await callerConn.beginTransaction();
    let n2Id;
    try {
      const n2 = await NotificationService.createNotification(
        {
          recipient_user_id: userA.id,
          complaint_id: complaintId,
          notification_type: 'status_updated',
          title: 'Status Updated',
          message: 'Under review.'
        },
        callerConn
      );
      n2Id = n2.id;
      auditReport.createdIds.notifications.push(n2Id);
      await callerConn.commit();
    } finally {
      callerConn.release();
    }
    const [dbN2] = await pool.query('SELECT * FROM notifications WHERE id = ?', [n2Id]);
    recordCheck('Caller-provided transaction connection committed successfully', dbN2.length === 1);

    // 2c. Rollback with caller transaction
    const rollbackConn = await pool.getConnection();
    await rollbackConn.beginTransaction();
    let rolledBackId;
    try {
      const n3 = await NotificationService.createNotification(
        {
          recipient_user_id: userA.id,
          notification_type: 'temp_alert',
          title: 'Will Rollback',
          message: 'This should not persist.'
        },
        rollbackConn
      );
      rolledBackId = n3.id;
      // Do not commit — rollback!
      await rollbackConn.rollback();
    } finally {
      rollbackConn.release();
    }
    const [dbN3] = await pool.query('SELECT * FROM notifications WHERE id = ?', [rolledBackId]);
    recordCheck('Caller-provided transaction rollback leaves zero rows in MySQL', dbN3.length === 0);

    // 2d. Notification for User B
    const n4 = await NotificationService.createNotification(
      {
        recipient_user_id: userB.id,
        notification_type: 'assignment_alert',
        title: 'Staff Assignment',
        message: 'New issue assigned.'
      },
      null,
      pool
    );
    auditReport.createdIds.notifications.push(n4.id);
    recordCheck('Created notification for User B', n4.id > 0);

    // -------------------------------------------------------------------------
    // 3. SECURE API ROUTE INTEGRATION TESTS
    // -------------------------------------------------------------------------
    console.log('\n--- 3. API Routes: Ownership Isolation & Read State Operations ---');

    // 3a. GET /api/notifications for User A
    const resListA = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dataListA = await resListA.json();
    recordCheck(
      'GET /api/notifications returns 200 and only User A notifications',
      resListA.status === 200 &&
        dataListA.data.notifications.length === 2 &&
        dataListA.data.notifications.every((n) => n.recipient_user_id === userA.id)
    );

    // 3b. Unread count for User A
    const resCountA = await fetch(`${baseUrl}/api/notifications/unread-count`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dataCountA = await resCountA.json();
    recordCheck('GET /api/notifications/unread-count returns 2 unread for User A', dataCountA.data.unread_count === 2);

    // 3c. Mark single notification read (n1 by User A)
    const resRead1 = await fetch(`${baseUrl}/api/notifications/${n1.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dataRead1 = await resRead1.json();
    const [dbCheckN1] = await pool.query('SELECT is_read, read_at FROM notifications WHERE id = ?', [n1.id]);
    recordCheck(
      'PATCH /api/notifications/:id/read sets is_read = 1 and populates read_at in MySQL',
      resRead1.status === 200 && dbCheckN1[0].is_read === 1 && dbCheckN1[0].read_at !== null
    );

    // 3d. Idempotency test (repeat marking n1)
    const resReadRepeat = await fetch(`${baseUrl}/api/notifications/${n1.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    recordCheck('Repeated mark-as-read is safely idempotent (HTTP 200)', resReadRepeat.status === 200);

    // 3e. Cross-user isolation: User B attempts to mark User A's notification
    const resCross = await fetch(`${baseUrl}/api/notifications/${n1.id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenB}` }
    });
    recordCheck('Cross-user mark-read returns HTTP 404 (prevents enumeration & modification)', resCross.status === 404);

    // 3f. Mark all read for User A
    const resMarkAll = await fetch(`${baseUrl}/api/notifications/mark-all-read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dataMarkAll = await resMarkAll.json();
    recordCheck('PATCH /api/notifications/mark-all-read succeeds', resMarkAll.status === 200 && dataMarkAll.data.updated_count === 1);

    // 3g. Verify User A unread count is now 0, while User B's unread notification remains untouched
    const resCountAFinal = await fetch(`${baseUrl}/api/notifications/unread-count`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    });
    const dataCountAFinal = await resCountAFinal.json();
    const [dbCheckUserB] = await pool.query('SELECT is_read FROM notifications WHERE id = ?', [n4.id]);
    recordCheck(
      'User A unread count is 0; User B unread notification remains untouched (is_read = 0)',
      dataCountAFinal.data.unread_count === 0 && dbCheckUserB[0].is_read === 0
    );

  } finally {
    console.log('\n--- 4. Cleaning Up Audit Records ---');
    try {
      if (auditReport.createdIds.notifications.length > 0) {
        await pool.query('DELETE FROM notifications WHERE id IN (?)', [auditReport.createdIds.notifications]);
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

    console.log('[Cleanup Complete] All Task 9.3A audit fixtures removed safely.');
    await new Promise((resolve) => server.close(resolve));
    await pool.end();
  }

  const allPassed = auditReport.checks.every((c) => c.passed);
  console.log(`\n======================================================`);
  console.log(`Audit Summary: ${auditReport.checks.filter((c) => c.passed).length} / ${auditReport.checks.length} checks PASSED.`);
  console.log(`Overall Result: ${allPassed ? 'SUCCESS - ALL TASK 9.3A AUDIT CHECKS PASSED' : 'FAILURE'}`);
  console.log(`======================================================\n`);

  if (!allPassed) {
    process.exit(1);
  }
}

runTask93AAudit().catch((err) => {
  console.error('[Task 9.3A Audit Error]', err);
  process.exit(1);
});
