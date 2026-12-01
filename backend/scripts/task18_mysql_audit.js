import http from 'http';
import pool from '../src/config/database.js';
import app from '../src/app.js';
import { signToken } from '../src/utils/jwt.js';
import { hashPassword } from '../src/utils/password.js';
import { ComplaintService } from '../src/services/complaint.service.js';
import { CommitmentService } from '../src/services/commitment.service.js';
import { ExtensionService } from '../src/services/extension.service.js';
import { NotificationService } from '../src/services/notification.service.js';

let server;
let baseUrl;
const results = [];

function record(group, name, passed, details = '') {
  results.push({ group, name, passed, details });
  console.log(`  ${passed ? '✔ PASS' : '✖ FAIL'} [${group}] ${name}${details ? ' - ' + details : ''}`);
}

async function req(path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data };
}

async function run() {
  console.log('================================================================');
  console.log('TASK 18.1, 18.2 & OUTSTANDING 17.3 — REAL MYSQL AUDIT');
  console.log('================================================================\n');

  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  console.log(`Ephemeral test server listening on ${baseUrl}\n`);

  const ts = Date.now();
  const createdUserIds = [];
  const createdDeptIds = [];
  let createdCatId = null;
  let createdComplaintId = null;
  let createdCommitmentId = null;
  let createdExtensionId = null;

  try {
    const pwHash = await hashPassword('AuditPass@123');
    const [roles] = await pool.query(`SELECT id, role_name FROM roles`);
    const roleId = (name) => roles.find((r) => r.role_name === name)?.id;

    // Provision 2 isolated departments
    const [dA] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, 'Temp Dept A', 1)`,
      [`T18 Dept A ${ts}`]
    );
    const [dB] = await pool.query(
      `INSERT INTO departments (department_name, description, is_active) VALUES (?, 'Temp Dept B', 1)`,
      [`T18 Dept B ${ts}`]
    );
    const deptAId = dA.insertId;
    const deptBId = dB.insertId;
    createdDeptIds.push(deptAId, deptBId);

    const makeUser = async (name, email, role, deptId = null, stuId = null) => {
      const [r] = await pool.query(
        `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [name, email, pwHash, roleId(role), deptId, stuId]
      );
      createdUserIds.push(r.insertId);
      return r.insertId;
    };

    const adminId = await makeUser(`T18 Admin ${ts}`, `t18_admin_${ts}@audit.test`, 'Administrator', null);
    const hodAId = await makeUser(`T18 HOD A ${ts}`, `t18_hoda_${ts}@audit.test`, 'Department Head', deptAId);
    const studentId = await makeUser(`T18 Student ${ts}`, `t18_stu_${ts}@audit.test`, 'Student', deptAId, `T18STU${ts}`);
    const staffUnassignedId = await makeUser(`T18 Staff Unassigned ${ts}`, `t18_staffu_${ts}@audit.test`, 'Staff', null);
    const staffConcId = await makeUser(`T18 Staff Conc ${ts}`, `t18_staffc_${ts}@audit.test`, 'Staff', null);

    await pool.query(`UPDATE departments SET department_head_id = ? WHERE id = ?`, [hodAId, deptAId]);

    const adminToken = signToken({ userId: adminId });
    const hodToken = signToken({ userId: hodAId });
    const studentToken = signToken({ userId: studentId });
    const staffToken = signToken({ userId: staffUnassignedId });

    // =========================================================================
    // 1. CATEGORIES (TASK 18.1 PART 4)
    // =========================================================================
    console.log('--- 1. COMPLAINT CATEGORIES ---');
    const catsRes = await req('/api/categories');
    const cats = catsRes.data?.data?.categories || [];
    record('18.1-CAT', 'GET /api/categories returns 8+ seeded active categories',
      catsRes.status === 200 && cats.length >= 8 && cats.some((c) => c.id === 1 && c.category_name === 'Infrastructure & Facilities'),
      `Count=${cats.length}`);

    const catDeny = await req('/api/categories', {
      method: 'POST',
      headers: { Authorization: `Bearer ${studentToken}` },
      body: { category_name: `Denied Cat ${ts}` }
    });
    record('18.1-CAT', 'Non-Admin category creation denied (403)', catDeny.status === 403, `Status=${catDeny.status}`);

    const catCreate = await req('/api/categories', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { category_name: `Audit Category ${ts}`, description: 'Temp audit category' }
    });
    createdCatId = catCreate.data?.data?.category?.id;
    record('18.1-CAT', 'Admin creates category (201) + audit log', catCreate.status === 201 && Boolean(createdCatId), `ID=${createdCatId}`);

    const catDup = await req('/api/categories', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { category_name: `Audit Category ${ts}` }
    });
    record('18.1-CAT', 'Duplicate category rejected (409)', catDup.status === 409, `Status=${catDup.status}`);

    const catDeactivate = await req(`/api/categories/${createdCatId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false }
    });
    record('18.1-CAT', 'Admin deactivates category (200)', catDeactivate.status === 200 && catDeactivate.data?.data?.category?.is_active === false);

    // =========================================================================
    // 2. DEPARTMENTS (TASK 18.1 PART 3)
    // =========================================================================
    console.log('\n--- 2. DEPARTMENTS ---');
    const deptCreate = await req('/api/departments', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_name: `T18 Empty Dept ${ts}`, description: 'No dependents' }
    });
    const emptyDeptId = deptCreate.data?.data?.department?.id;
    if (emptyDeptId) createdDeptIds.push(emptyDeptId);
    record('18.1-DEPT', 'Admin creates department (201)', deptCreate.status === 201 && Boolean(emptyDeptId), `ID=${emptyDeptId}`);

    const deptDeactBlocked = await req(`/api/departments/${deptAId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false }
    });
    record('18.1-DEPT', 'Deactivating department with active users blocked (409)', deptDeactBlocked.status === 409, `Status=${deptDeactBlocked.status}`);

    const deptDeactOk = await req(`/api/departments/${emptyDeptId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false }
    });
    record('18.1-DEPT', 'Deactivating empty department succeeds (200)', deptDeactOk.status === 200 && deptDeactOk.data?.data?.department?.is_active === false);

    // =========================================================================
    // 3. USER MANAGEMENT & SECURITY (TASK 18.1 PART 2)
    // =========================================================================
    console.log('\n--- 3. USER MANAGEMENT ---');
    const usersDeny = await req('/api/users', { headers: { Authorization: `Bearer ${hodToken}` } });
    record('18.1-USER', 'HOD denied access to /api/users (403)', usersDeny.status === 403, `Status=${usersDeny.status}`);

    const usersSearch = await req(`/api/users?search=${encodeURIComponent(`t18_stu_${ts}`)}&page=1&limit=10`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const foundUser = usersSearch.data?.data?.users?.[0];
    record('18.1-USER', 'Admin searches users with pagination & excludes password_hash',
      usersSearch.status === 200 && foundUser?.id === studentId && foundUser.password_hash === undefined,
      `Found=${foundUser?.id}`);

    const roleEsc = await req(`/api/users/${studentId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { role: 'Administrator' }
    });
    record('18.1-USER', 'Arbitrary role escalation rejected (400)', roleEsc.status === 400, `Status=${roleEsc.status}`);

    const deactUser = await req(`/api/users/${studentId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false }
    });
    const inactiveLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: `t18_stu_${ts}@audit.test`, password: 'AuditPass@123' }
    });
    record('18.1-USER', 'Deactivated user cannot login (403)',
      deactUser.status === 200 && inactiveLogin.status === 403, `LoginStatus=${inactiveLogin.status}`);

    await req(`/api/users/${studentId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: true }
    });

    const selfDeact = await req(`/api/users/${adminId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { is_active: false }
    });
    record('18.1-USER', 'Admin self-deactivation blocked (400)', selfDeact.status === 400, `Status=${selfDeact.status}`);

    // =========================================================================
    // 4. STAFF DEPARTMENT ASSIGNMENT & SAFETY (TASK 18.2)
    // =========================================================================
    console.log('\n--- 4. STAFF DEPARTMENT ASSIGNMENT ---');
    const unassignedRes = await req('/api/staff?assignment_status=unassigned', {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    const hasUnassigned = (unassignedRes.data?.data?.staff || []).some((s) => s.id === staffUnassignedId);
    record('18.2-STAFF', 'Admin queries unassigned staff via GET /api/staff?assignment_status=unassigned',
      unassignedRes.status === 200 && hasUnassigned, `FoundUnassigned=${hasUnassigned}`);

    const hodUnassignedDeny = await req('/api/staff?assignment_status=unassigned', {
      headers: { Authorization: `Bearer ${hodToken}` }
    });
    record('18.2-STAFF', 'HOD cannot query unassigned staff (403)', hodUnassignedDeny.status === 403, `Status=${hodUnassignedDeny.status}`);

    const hodAssignDeny = await req(`/api/users/${staffUnassignedId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${hodToken}` },
      body: { department_id: deptAId }
    });
    record('18.2-STAFF', 'HOD cannot change staff department (403)', hodAssignDeny.status === 403, `Status=${hodAssignDeny.status}`);

    const nonStaffAssign = await req(`/api/users/${studentId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_id: deptAId }
    });
    record('18.2-STAFF', 'Non-Staff department assignment rejected (400)', nonStaffAssign.status === 400, `Status=${nonStaffAssign.status}`);

    const inactiveDeptAssign = await req(`/api/users/${staffUnassignedId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_id: emptyDeptId }
    });
    record('18.2-STAFF', 'Inactive department assignment rejected (400)', inactiveDeptAssign.status === 400, `Status=${inactiveDeptAssign.status}`);

    const assignOk = await req(`/api/users/${staffUnassignedId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_id: deptAId }
    });
    record('18.2-STAFF', 'Admin assigns unassigned Staff to Dept A (200)',
      assignOk.status === 200 && assignOk.data?.data?.user?.department_id === deptAId,
      `Dept=${assignOk.data?.data?.user?.department_id}`);

    const dupAssign = await req(`/api/users/${staffUnassignedId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_id: deptAId }
    });
    record('18.2-STAFF', 'Duplicate same-department assignment rejected (409)', dupAssign.status === 409, `Status=${dupAssign.status}`);

    // Create complaint, assign to staffUnassignedId, and verify transfer is blocked
    const comp = await ComplaintService.createComplaint(
      studentId,
      {
        title: `T18 Safety Check Complaint ${ts}`,
        description: 'Testing staff department transfer safety with active responsibility.',
        category_id: 1,
        department_id: deptAId,
        location: 'Block A',
        severity: 'medium'
      }
    );
    createdComplaintId = comp.id;

    await ComplaintService.assignComplaint(
      createdComplaintId,
      { assigned_to: staffUnassignedId, assignment_notes: 'Active assignment' },
      { id: hodAId, role: 'Department Head', department_id: deptAId }
    );

    const transferBlocked = await req(`/api/users/${staffUnassignedId}/department`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: { department_id: deptBId }
    });
    record('18.2-STAFF', 'Department change blocked when Staff has active assignment (409)',
      transferBlocked.status === 409, `Status=${transferBlocked.status}`);

    // Concurrent assignment test
    const [conc1, conc2] = await Promise.all([
      req(`/api/users/${staffConcId}/department`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { department_id: deptAId }
      }),
      req(`/api/users/${staffConcId}/department`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: { department_id: deptAId }
      })
    ]);
    const concStatuses = [conc1.status, conc2.status].sort();
    record('18.2-STAFF', 'Concurrent identical staff department assignments serialized cleanly (200 & 409)',
      concStatuses[0] === 200 && concStatuses[1] === 409, `Statuses=${concStatuses.join(',')}`);

    // =========================================================================
    // 5. OUTSTANDING TASK 17.3 CHECKS
    // =========================================================================
    console.log('\n--- 5. OUTSTANDING TASK 17.3 CHECKS ---');
    const futureDate = new Date(Date.now() + 5 * 86400000).toISOString();
    const commitment = await CommitmentService.createCommitment(
      createdComplaintId,
      {
        assigned_to: staffUnassignedId,
        required_action: 'Inspect and repair power line in Block A.',
        expected_outcome: 'Stable power restored.',
        deadline: futureDate
      },
      { id: hodAId, role: 'Department Head', department_id: deptAId }
    );
    createdCommitmentId = commitment.id;

    const extDate = new Date(Date.now() + 8 * 86400000).toISOString();
    const ext = await ExtensionService.requestExtension(
      createdCommitmentId,
      { requested_deadline: extDate, reason: 'Waiting for replacement hardware component delivery.' },
      { id: staffUnassignedId, role: 'Staff', department_id: deptAId }
    );
    createdExtensionId = ext.id;

    // Clear notifications for this complaint before failure injection test
    await pool.query(`DELETE FROM notifications WHERE complaint_id = ?`, [createdComplaintId]);

    const origCreateNotif = NotificationService.createNotification;
    NotificationService.createNotification = async () => {
      throw new Error('Injected failure during extension approval notification');
    };
    let extRollbackCaught = false;
    try {
      await ExtensionService.approveExtension(
        createdExtensionId,
        { remarks: 'Approved' },
        { id: hodAId, role: 'Department Head', department_id: deptAId }
      );
    } catch {
      extRollbackCaught = true;
    } finally {
      NotificationService.createNotification = origCreateNotif;
    }

    const [[extAfter]] = await pool.query(`SELECT approval_status FROM deadline_extensions WHERE id = ?`, [createdExtensionId]);
    const [[notifAfter]] = await pool.query(`SELECT COUNT(*) AS cnt FROM notifications WHERE complaint_id = ?`, [createdComplaintId]);
    record('17.3-RB', 'Extension approval notification failure rolls back extension & notifications',
      extRollbackCaught && extAfter.approval_status === 'pending' && Number(notifAfter.cnt) === 0,
      `Caught=${extRollbackCaught}, ExtStatus=${extAfter.approval_status}, Notifs=${notifAfter.cnt}`);

    // Orphan check accounting for ON DELETE SET NULL
    const [[orphanCheck]] = await pool.query(`
      SELECT
        SUM(CASE WHEN u.id IS NULL THEN 1 ELSE 0 END) AS missing_recipients,
        SUM(CASE WHEN n.complaint_id IS NOT NULL AND c.id IS NULL THEN 1 ELSE 0 END) AS broken_complaints,
        SUM(CASE WHEN n.commitment_id IS NOT NULL AND cm.id IS NULL THEN 1 ELSE 0 END) AS broken_commitments
      FROM notifications n
      LEFT JOIN users u ON n.recipient_user_id = u.id
      LEFT JOIN complaints c ON n.complaint_id = c.id
      LEFT JOIN commitments cm ON n.commitment_id = cm.id
    `);
    record('17.3-ORPHAN', 'Zero orphaned notification recipients or broken complaint/commitment references',
      Number(orphanCheck.missing_recipients) === 0 &&
      Number(orphanCheck.broken_complaints) === 0 &&
      Number(orphanCheck.broken_commitments) === 0,
      JSON.stringify(orphanCheck));

    // Verify audit logs created during Task 18
    const [auditRows] = await pool.query(
      `SELECT action, COUNT(*) AS cnt FROM audit_logs WHERE actor_user_id = ? GROUP BY action`,
      [adminId]
    );
    record('18.1-AUDIT', 'Audit logs recorded for admin mutations',
      auditRows.length >= 5,
      auditRows.map((a) => `${a.action}:${a.cnt}`).join(', '));
  } finally {
    // Cleanup ONLY temporary audit records created in this run
    if (createdComplaintId) {
      await pool.query(`DELETE FROM notifications WHERE complaint_id = ?`, [createdComplaintId]);
      await pool.query(`DELETE FROM deadline_extensions WHERE commitment_id IN (SELECT id FROM commitments WHERE complaint_id = ?)`, [createdComplaintId]);
      await pool.query(`DELETE FROM commitments WHERE complaint_id = ?`, [createdComplaintId]);
      await pool.query(`DELETE FROM complaint_assignments WHERE complaint_id = ?`, [createdComplaintId]);
      await pool.query(`DELETE FROM complaint_status_history WHERE complaint_id = ?`, [createdComplaintId]);
      await pool.query(`DELETE FROM complaints WHERE id = ?`, [createdComplaintId]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE actor_user_id IN (?)`, [createdUserIds]);
      await pool.query(`DELETE FROM notifications WHERE recipient_user_id IN (?)`, [createdUserIds]);
      await pool.query(`UPDATE departments SET department_head_id = NULL WHERE department_head_id IN (?)`, [createdUserIds]);
      await pool.query(`DELETE FROM users WHERE id IN (?)`, [createdUserIds]);
    }
    if (createdDeptIds.length > 0) {
      await pool.query(`DELETE FROM departments WHERE id IN (?)`, [createdDeptIds]);
    }
    if (createdCatId) {
      await pool.query(`DELETE FROM categories WHERE id = ?`, [createdCatId]);
    }
    if (server) await new Promise((r) => server.close(r));
    await pool.end();
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n================================================================`);
  console.log(`TASK 18 AUDIT SUMMARY: ${passed}/${results.length} PASSED, ${failed} FAILED`);
  console.log(`================================================================`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Fatal Task 18 audit error:', err);
  process.exit(1);
});
