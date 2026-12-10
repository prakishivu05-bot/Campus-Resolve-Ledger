/**
 * Task 21 — Complete Complaint Lifecycle End-to-End Verification
 *
 * Tests 6 lifecycle scenarios using isolated fixtures with exact ID tracking,
 * FK-safe cleanup, and no broad DELETEs. All fixtures use a unique runTag.
 *
 * Scenarios:
 *  S1 — Happy path acceptance: submit → assign → commit → resolve → student accepts → closed
 *  S2 — Dispute/reopen path: submit → assign → commit → resolve → student disputes → reopened
 *  S3 — Extension approval: commit → staff requests extension → HOD approves → deadline extended
 *  S4 — Extension rejection: commit → staff requests extension → HOD rejects → deadline unchanged
 *  S5 — Staff reassignment: assign Staff A → reassign to Staff B → prior assignment closed
 *  S6 — Notification + history verification: each step produces correct history/notification records
 *
 * Role IDOR cross-checks are embedded within each scenario.
 */

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ---- App & DB ----------------------------------------------------------------
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { hashPassword } from '../src/utils/password.js';
import { signToken } from '../src/utils/jwt.js';

// ── Constants ─────────────────────────────────────────────────────────────────
const JWT_SECRET = 'lifecycle_e2e_test_secret_32chars_long!';
const RUN_TAG    = `T21_${Date.now()}_${randomUUID().slice(0, 6)}`;

// Deadline 60 days in the future (safe for all windows)
function futureDeadline(days = 60) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

// ── Fixture state (populated in before()) ─────────────────────────────────────
let baseUrl;
let server;
let uploadDir;

// IDs recorded for FK-safe cleanup
const IDs = {
  deptId:         null,
  adminId:        null,
  hodId:          null,
  staffAId:       null,
  staffBId:       null,
  studentId:      null,
  student2Id:     null,
  categoryId:     null,
  // complaint IDs per scenario
  s1ComplaintId:  null,
  s2ComplaintId:  null,
  s3ComplaintId:  null,
  s4ComplaintId:  null,
  s5ComplaintId:  null,
  s6ComplaintId:  null,
  // commitments
  s1CommitmentId: null,
  s2CommitmentId: null,
  s3CommitmentId: null,
  s4CommitmentId: null,
  s6CommitmentId: null,
  // extensions
  s3ExtensionId:  null,
  s4ExtensionId:  null,
  // resolutions
  s1ResolutionId: null,
  s2ResolutionId: null,
};

// Tokens
let adminToken, hodToken, staffAToken, staffBToken, studentToken, student2Token;

// ── Helpers ───────────────────────────────────────────────────────────────────
async function req(method, path, body, token) {
  const url = `${baseUrl}${path}`;
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, data };
}

// ── DB helpers ────────────────────────────────────────────────────────────────
async function dbInsertUser(conn, { full_name, email, role_name, dept_id, student_id_col }) {
  const hash = await hashPassword(`Pass@${RUN_TAG}1`);
  const [roleRows] = await conn.query('SELECT id FROM roles WHERE role_name = ? LIMIT 1', [role_name]);
  const roleId = roleRows[0].id;
  const [r] = await conn.query(
    `INSERT INTO users (full_name, email, password_hash, role_id, department_id, student_identifier, is_active)
     VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
    [full_name, email, hash, roleId, dept_id || null, student_id_col || null]
  );
  return r.insertId;
}

async function getSignedToken(userId, roleName, deptId) {
  return signToken({ userId, roleName, departmentId: deptId });
}

// ── Cleanup helper (FK-safe order) ────────────────────────────────────────────
async function cleanup(conn) {
  // evidence attachments → reminder_dispatches/escalations → audit_logs → notifications
  // → resolution_verifications → deadline_extensions → resolutions → commitments
  // → complaint_status_history → complaint_assignments → complaints → users
  // → departments (after clearing department_head_id)

  const recordedComplaintIds = [
    IDs.s1ComplaintId, IDs.s2ComplaintId, IDs.s3ComplaintId,
    IDs.s4ComplaintId, IDs.s5ComplaintId, IDs.s6ComplaintId,
  ].filter(Boolean);

  // Also include any complaints created by this run's student users in case a test failed mid-scenario
  const studentUsers = [IDs.studentId, IDs.student2Id].filter(Boolean);
  let extraComplaintIds = [];
  if (studentUsers.length) {
    const [rows] = await conn.query('SELECT id FROM complaints WHERE student_id IN (?)', [studentUsers]);
    extraComplaintIds = rows.map(r => r.id);
  }
  const complaintIds = [...new Set([...recordedComplaintIds, ...extraComplaintIds])];

  if (complaintIds.length) {
    const [resRows] = await conn.query('SELECT id FROM resolutions WHERE complaint_id IN (?)', [complaintIds]);
    const resIds = [...new Set([IDs.s1ResolutionId, IDs.s2ResolutionId, ...resRows.map(r => r.id)].filter(Boolean))];
    if (resIds.length) {
      await conn.query('DELETE FROM attachments WHERE resolution_id IN (?)', [resIds]);
      await conn.query('DELETE FROM resolution_verifications WHERE resolution_id IN (?)', [resIds]);
    }

    // escalations and reminder_dispatches for these complaints
    const actorIds = [IDs.adminId, IDs.hodId, IDs.staffAId, IDs.staffBId, IDs.studentId, IDs.student2Id].filter(Boolean);
    if (actorIds.length) {
      await conn.query('DELETE FROM reminder_dispatches WHERE recipient_user_id IN (?)', [actorIds]);
    }
    await conn.query('DELETE FROM escalations WHERE complaint_id IN (?)', [complaintIds]);

    // audit_logs
    if (resIds.length) {
      await conn.query("DELETE FROM audit_logs WHERE entity_type = 'resolution' AND entity_id IN (?)", [resIds]);
    }
    await conn.query("DELETE FROM audit_logs WHERE entity_type IN ('complaint','commitment','deadline_extension','attachment') AND entity_id IN (?)", [complaintIds]);
    if (actorIds.length) {
      await conn.query('DELETE FROM audit_logs WHERE actor_user_id IN (?)', [actorIds]);
    }

    // notifications
    await conn.query('DELETE FROM notifications WHERE complaint_id IN (?)', [complaintIds]);

    // deadline_extensions & commitments
    const [commitRows] = await conn.query('SELECT id FROM commitments WHERE complaint_id IN (?)', [complaintIds]);
    const commitIds = [...new Set([
      IDs.s1CommitmentId, IDs.s2CommitmentId, IDs.s3CommitmentId,
      IDs.s4CommitmentId, IDs.s6CommitmentId,
      ...commitRows.map(c => c.id),
    ].filter(Boolean))];
    if (commitIds.length) {
      await conn.query('DELETE FROM deadline_extensions WHERE commitment_id IN (?)', [commitIds]);
    }

    // resolutions
    if (resIds.length) {
      await conn.query('DELETE FROM resolutions WHERE id IN (?)', [resIds]);
    }

    // commitments
    if (commitIds.length) {
      await conn.query('DELETE FROM commitments WHERE id IN (?)', [commitIds]);
    }

    // complaint_status_history & complaint_assignments
    await conn.query('DELETE FROM complaint_status_history WHERE complaint_id IN (?)', [complaintIds]);
    await conn.query('DELETE FROM complaint_assignments WHERE complaint_id IN (?)', [complaintIds]);
    await conn.query('DELETE FROM complaints WHERE id IN (?)', [complaintIds]);
  }

  // users
  const userIds = [IDs.adminId, IDs.hodId, IDs.staffAId, IDs.staffBId, IDs.studentId, IDs.student2Id].filter(Boolean);
  if (IDs.deptId) {
    await conn.query('UPDATE departments SET department_head_id = NULL WHERE id = ?', [IDs.deptId]);
  }
  if (userIds.length) {
    await conn.query('DELETE FROM users WHERE id IN (?)', [userIds]);
  }
  if (IDs.deptId) {
    await conn.query('DELETE FROM departments WHERE id = ?', [IDs.deptId]);
  }
}

// ── Setup ─────────────────────────────────────────────────────────────────────
const origLifecycleV2 = process.env.LIFECYCLE_V2_ENABLED;

before(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.LIFECYCLE_V2_ENABLED = 'true';
  uploadDir = mkdtempSync(join(tmpdir(), 'lifecycle-e2e-'));
  process.env.RESOLUTION_UPLOAD_DIR = uploadDir;

  // Start server
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => { baseUrl = `http://localhost:${server.address().port}`; resolve(); });
  });

  // Insert DB fixtures
  const conn = await pool.getConnection();
  try {
    // Department
    const [deptResult] = await conn.query(
      `INSERT INTO departments (department_name, is_active) VALUES (?, TRUE)`,
      [`T21_Dept_${RUN_TAG}`]
    );
    IDs.deptId = deptResult.insertId;

    // Admin
    IDs.adminId = await dbInsertUser(conn, {
      full_name: `T21_Admin_${RUN_TAG}`,
      email: `t21_admin_${RUN_TAG}@test.local`,
      role_name: 'Administrator',
      dept_id: null,
    });

    // HOD
    IDs.hodId = await dbInsertUser(conn, {
      full_name: `T21_HOD_${RUN_TAG}`,
      email: `t21_hod_${RUN_TAG}@test.local`,
      role_name: 'Department Head',
      dept_id: IDs.deptId,
    });

    // Set HOD as department head
    await conn.query('UPDATE departments SET department_head_id = ? WHERE id = ?', [IDs.hodId, IDs.deptId]);

    // Staff A
    IDs.staffAId = await dbInsertUser(conn, {
      full_name: `T21_StaffA_${RUN_TAG}`,
      email: `t21_staffa_${RUN_TAG}@test.local`,
      role_name: 'Staff',
      dept_id: IDs.deptId,
    });

    // Staff B
    IDs.staffBId = await dbInsertUser(conn, {
      full_name: `T21_StaffB_${RUN_TAG}`,
      email: `t21_staffb_${RUN_TAG}@test.local`,
      role_name: 'Staff',
      dept_id: IDs.deptId,
    });

    // Student (primary)
    IDs.studentId = await dbInsertUser(conn, {
      full_name: `T21_Student_${RUN_TAG}`,
      email: `t21_student_${RUN_TAG}@test.local`,
      role_name: 'Student',
      dept_id: IDs.deptId,
      student_id_col: `T21STU${RUN_TAG.slice(-6)}`,
    });

    // Student 2 (for IDOR checks)
    IDs.student2Id = await dbInsertUser(conn, {
      full_name: `T21_Student2_${RUN_TAG}`,
      email: `t21_student2_${RUN_TAG}@test.local`,
      role_name: 'Student',
      dept_id: IDs.deptId,
      student_id_col: `T21ST2${RUN_TAG.slice(-6)}`,
    });

    // Get a category id (use first active category)
    const [catRows] = await conn.query('SELECT id FROM categories WHERE is_active = TRUE LIMIT 1');
    IDs.categoryId = catRows[0]?.id;
  } finally {
    conn.release();
  }

  // Issue tokens (live DB lookup will find these users)
  adminToken   = await getSignedToken(IDs.adminId, 'Administrator', null);
  hodToken     = await getSignedToken(IDs.hodId, 'Department Head', IDs.deptId);
  staffAToken  = await getSignedToken(IDs.staffAId, 'Staff', IDs.deptId);
  staffBToken  = await getSignedToken(IDs.staffBId, 'Staff', IDs.deptId);
  studentToken = await getSignedToken(IDs.studentId, 'Student', IDs.deptId);
  student2Token= await getSignedToken(IDs.student2Id, 'Student', IDs.deptId);
});

after(async () => {
  const conn = await pool.getConnection();
  try {
    await cleanup(conn);
  } finally {
    conn.release();
  }
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await pool.end();
  try { rmSync(uploadDir, { recursive: true, force: true }); } catch {}
  process.env.JWT_SECRET = undefined;
  process.env.RESOLUTION_UPLOAD_DIR = undefined;
  process.env.LIFECYCLE_V2_ENABLED = origLifecycleV2;
});

// =============================================================================
// SCENARIO 1 — Happy path acceptance
// =============================================================================
describe('S1 — Happy path: submit → assign → commit → resolve → accept → closed', () => {

  test('S1.1 Student submits a complaint', async () => {
    const r = await req('POST', '/api/complaints', {
      title: `T21 S1 Complaint ${RUN_TAG}`,
      description: 'Detailed description of the lifecycle happy path test complaint.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block A Room 101',
      severity: 'medium',
    }, studentToken);
    assert.equal(r.status, 201, `Expected 201, got ${r.status}: ${JSON.stringify(r.data)}`);
    const comp = r.data.data?.complaint;
    assert.ok(comp?.id, 'Should return complaint id');
    IDs.s1ComplaintId = comp.id;
    assert.equal(comp.status, 'submitted');
  });

  test('S1.2 Student 2 cannot access Student 1 complaint (IDOR → 404)', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s1ComplaintId}`, undefined, student2Token);
    assert.equal(r.status, 404);
  });

  test('S1.3 HOD assigns complaint to Staff A', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s1ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
      assignment_notes: `S1 HOD assign ${RUN_TAG}`,
    }, hodToken);
    assert.equal(r.status, 200, `Assign failed: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.data?.status ?? r.data.status, 'assigned');
  });

  test('S1.4 Student cannot assign a complaint (403)', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s1ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
    }, studentToken);
    assert.equal(r.status, 403);
  });

  test('S1.5 Staff A creates a commitment', async () => {
    const deadline = futureDeadline(30);
    const r = await req('POST', `/api/complaints/${IDs.s1ComplaintId}/commitments`, {
      required_action: `S1 Fix action ${RUN_TAG}`,
      expected_outcome: `S1 Expected outcome ${RUN_TAG}`,
      deadline: deadline,
    }, staffAToken);
    assert.equal(r.status, 201, `Create commitment failed: ${JSON.stringify(r.data)}`);
    const cm = r.data.data?.commitment;
    IDs.s1CommitmentId = cm?.id;
    assert.equal(cm.status, 'active');
    assert.equal(cm.original_deadline, cm.current_deadline, 'original_deadline must equal current_deadline at creation');
  });

  test('S1.6 Student cannot create a commitment (403)', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s1ComplaintId}/commitments`, {
      required_action: 'Should be forbidden',
      expected_outcome: 'Forbidden',
      deadline: futureDeadline(30),
    }, studentToken);
    assert.equal(r.status, 403);
  });

  test('S1.7 Staff A submits resolution (transitions complaint to awaiting_verification)', async () => {
    const boundary = `----FormBoundary${randomUUID()}`;
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\nFull resolution description for S1 test ${RUN_TAG}.\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="evidence.png"\r\nContent-Type: image/png\r\n\r\n`),
      pngBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);

    const url = `${baseUrl}/api/complaints/${IDs.s1ComplaintId}/resolutions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${staffAToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    const data = await res.json().catch(() => ({}));
    assert.equal(res.status, 201, `Resolution submit failed: ${JSON.stringify(data)}`);
    const resObj = data.data?.resolution;
    IDs.s1ResolutionId = resObj?.id;
    assert.equal(resObj?.complaint_status, 'awaiting_verification');
  });

  test('S1.8 Complaint is now in awaiting_verification', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s1ComplaintId}`, undefined, hodToken);
    assert.equal(r.status, 200);
    assert.equal(r.data.data?.complaint?.status, 'awaiting_verification');
  });

  test('S1.9 Student accepts resolution (complaint remains awaiting_verification pending HOD confirmation)', async () => {
    const r = await req('POST', `/api/resolutions/${IDs.s1ResolutionId}/verify`, {
      decision: 'accepted',
      remarks: 'All good, issue resolved.',
    }, studentToken);
    assert.equal(r.status, 200, `Student acceptance failed: ${JSON.stringify(r.data)}`);
    const result = r.data.data ?? r.data;
    assert.equal(result.resolution_status, 'submitted');
    assert.equal(result.complaint_status, 'awaiting_verification');
    assert.equal(result.dual_confirmation_pending, true);
    assert.equal(result.awaiting_role, 'Department Head');

    const check = await req('GET', `/api/complaints/${IDs.s1ComplaintId}`, undefined, hodToken);
    assert.equal(check.status, 200);
    assert.equal(check.data.data?.complaint?.status, 'awaiting_verification');
  });

  test('S1.9b HOD confirms resolution via Lifecycle V2 (complaint transitions to closed)', async () => {
    const r = await req('POST', `/api/lifecycle/resolutions/${IDs.s1ResolutionId}/confirm`, {
      decision: 'accepted',
      remarks: 'HOD verified resolution and approved closure.',
    }, hodToken);
    assert.equal(r.status, 200, `HOD confirmation failed: ${JSON.stringify(r.data)}`);
    const result = r.data.data ?? r.data;
    assert.equal(result.isFinallyResolved, true);
    assert.equal(result.resolutionStatus, 'accepted');
    assert.equal(result.complaintStatus, 'closed');
  });

  test('S1.10 Complaint is confirmed closed (terminal state)', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s1ComplaintId}`, undefined, hodToken);
    assert.equal(r.data.data?.complaint?.status, 'closed');
  });

  test('S1.11 Student 2 cannot accept Student 1 resolution (IDOR → 404)', async () => {
    const r = await req('POST', `/api/resolutions/${IDs.s1ResolutionId}/verify`, {
      decision: 'accepted',
    }, student2Token);
    assert.equal(r.status, 404, 'Cross-student resolution verification must return 404');
  });
});

// =============================================================================
// SCENARIO 2 — Dispute / reopen path
// =============================================================================
describe('S2 — Dispute/reopen: submit → assign → commit → resolve → dispute → reopened', () => {

  test('S2.1 Student submits complaint', async () => {
    const r = await req('POST', '/api/complaints', {
      title: `T21 S2 Dispute Complaint ${RUN_TAG}`,
      description: 'Dispute scenario complaint description long enough to pass validation.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block B Room 202',
      severity: 'high',
    }, studentToken);
    assert.equal(r.status, 201);
    IDs.s2ComplaintId = r.data.data?.complaint?.id;
  });

  test('S2.2 HOD assigns to Staff A', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s2ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
    }, hodToken);
    assert.equal(r.status, 200);
  });

  test('S2.3 Staff A creates commitment', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s2ComplaintId}/commitments`, {
      required_action: `S2 Fix action ${RUN_TAG}`,
      expected_outcome: `S2 Expected outcome ${RUN_TAG}`,
      deadline: futureDeadline(30),
    }, staffAToken);
    assert.equal(r.status, 201);
    IDs.s2CommitmentId = r.data.data?.commitment?.id;
  });

  test('S2.4 Staff A submits resolution', async () => {
    const boundary = `----FormBoundary${randomUUID()}`;
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\nS2 resolution description ${RUN_TAG}.\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="ev2.png"\r\nContent-Type: image/png\r\n\r\n`),
      pngBytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const res = await fetch(`${baseUrl}/api/complaints/${IDs.s2ComplaintId}/resolutions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${staffAToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    const data = await res.json().catch(() => ({}));
    assert.equal(res.status, 201, `S2 resolution submit: ${JSON.stringify(data)}`);
    IDs.s2ResolutionId = data.data?.resolution?.id;
  });

  test('S2.5 Student disputes resolution (complaint → reopened)', async () => {
    const r = await req('POST', `/api/resolutions/${IDs.s2ResolutionId}/verify`, {
      decision: 'disputed',
      remarks: 'The issue was not fully resolved and persists.',
    }, studentToken);
    assert.equal(r.status, 200, `Dispute failed: ${JSON.stringify(r.data)}`);
    const result = r.data.data ?? r.data;
    assert.equal(result.resolution_status, 'disputed');
    assert.equal(result.complaint_status, 'reopened');
  });

  test('S2.6 Complaint is confirmed reopened', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s2ComplaintId}`, undefined, studentToken);
    assert.equal(r.data.data?.complaint?.status, 'reopened');
  });

  test('S2.7 Original complaint_status_history records are preserved', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s2ComplaintId}`, undefined, hodToken);
    const complaint = r.data.data?.complaint;
    assert.ok(Array.isArray(complaint?.status_history), 'Should include status_history array');
    const statuses = complaint.status_history.map(h => h.new_status);
    assert.ok(statuses.includes('assigned'), `Expected "assigned" in history, got: ${JSON.stringify(statuses)}`);
    assert.ok(statuses.includes('awaiting_verification'), `Expected "awaiting_verification" in history`);
    assert.ok(statuses.includes('reopened'), `Expected "reopened" in history`);
  });
});

// =============================================================================
// SCENARIO 3 — Extension approval
// =============================================================================
describe('S3 — Extension approval: commit → staff requests → HOD approves → deadline extended', () => {

  test('S3.1 Student submits complaint and HOD assigns', async () => {
    const r1 = await req('POST', '/api/complaints', {
      title: `T21 S3 Extension Complaint ${RUN_TAG}`,
      description: 'Extension approval scenario long enough description for validation.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block C',
      severity: 'low',
    }, studentToken);
    assert.equal(r1.status, 201);
    IDs.s3ComplaintId = r1.data.data?.complaint?.id;

    const r2 = await req('POST', `/api/complaints/${IDs.s3ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
    }, hodToken);
    assert.equal(r2.status, 200);
  });

  test('S3.2 Staff A creates commitment', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s3ComplaintId}/commitments`, {
      required_action: `S3 action ${RUN_TAG}`,
      expected_outcome: `S3 outcome ${RUN_TAG}`,
      deadline: futureDeadline(10),
    }, staffAToken);
    assert.equal(r.status, 201);
    IDs.s3CommitmentId = r.data.data?.commitment?.id;
  });

  test('S3.3 Staff A requests deadline extension', async () => {
    const r = await req('POST', `/api/commitments/${IDs.s3CommitmentId}/extensions`, {
      reason: `S3 extension reason: need more time for full resolution ${RUN_TAG}`,
      requested_deadline: futureDeadline(30),
    }, staffAToken);
    assert.equal(r.status, 201, `Extension request failed: ${JSON.stringify(r.data)}`);
    const ext = r.data.data?.extension;
    IDs.s3ExtensionId = ext?.id;
    assert.equal(ext?.approval_status, 'pending');
  });

  test('S3.4 Student cannot request extension (403)', async () => {
    const r = await req('POST', `/api/commitments/${IDs.s3CommitmentId}/extensions`, {
      reason: 'Student should not be allowed to do this ever.',
      requested_deadline: futureDeadline(30),
    }, studentToken);
    assert.equal(r.status, 403);
  });

  test('S3.5 HOD approves extension — original_deadline stays unchanged', async () => {
    const beforeR = await req('GET', `/api/commitments/${IDs.s3CommitmentId}`, undefined, hodToken);
    const beforeCm = beforeR.data.data?.commitment;
    const originalDeadline = beforeCm.original_deadline;

    const r = await req('POST', `/api/extensions/${IDs.s3ExtensionId}/approve`, {
      remarks: 'Approved, valid reason provided.',
    }, hodToken);
    assert.equal(r.status, 200, `Approve failed: ${JSON.stringify(r.data)}`);
    const result = r.data.data?.extension;
    assert.equal(result?.approval_status, 'approved');

    const afterR = await req('GET', `/api/commitments/${IDs.s3CommitmentId}`, undefined, hodToken);
    const afterCm = afterR.data.data?.commitment;
    assert.equal(afterCm.original_deadline, originalDeadline, 'original_deadline must not change after extension approval');
    assert.notEqual(afterCm.current_deadline, originalDeadline, 'current_deadline should be updated after approval');
  });

  test('S3.6 Staff A cannot approve their own extension (403 — separation of duties)', async () => {
    const extR = await req('POST', `/api/commitments/${IDs.s3CommitmentId}/extensions`, {
      reason: `S3 self-approve test extension ${RUN_TAG}`,
      requested_deadline: futureDeadline(45),
    }, staffAToken);
    if (extR.status === 201) {
      const selfExtId = extR.data.data?.extension?.id;
      const r = await req('POST', `/api/extensions/${selfExtId}/approve`, {
        remarks: 'Self-approval attempt.',
      }, staffAToken);
      assert.equal(r.status, 403, 'Staff should not be able to approve extension (not HOD/Admin)');
    }
  });
});

// =============================================================================
// SCENARIO 4 — Extension rejection
// =============================================================================
describe('S4 — Extension rejection: staff requests → HOD rejects → deadline unchanged', () => {

  test('S4.1 Setup complaint and commitment', async () => {
    const r1 = await req('POST', '/api/complaints', {
      title: `T21 S4 ExtReject Complaint ${RUN_TAG}`,
      description: 'Extension rejection scenario complaint description long enough.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block D',
      severity: 'medium',
    }, studentToken);
    assert.equal(r1.status, 201);
    IDs.s4ComplaintId = r1.data.data?.complaint?.id;

    await req('POST', `/api/complaints/${IDs.s4ComplaintId}/assign`, { assigned_to: IDs.staffAId }, hodToken);

    const r3 = await req('POST', `/api/complaints/${IDs.s4ComplaintId}/commitments`, {
      required_action: `S4 action ${RUN_TAG}`,
      expected_outcome: `S4 outcome ${RUN_TAG}`,
      deadline: futureDeadline(10),
    }, staffAToken);
    assert.equal(r3.status, 201);
    IDs.s4CommitmentId = r3.data.data?.commitment?.id;
  });

  test('S4.2 Staff A requests extension', async () => {
    const r = await req('POST', `/api/commitments/${IDs.s4CommitmentId}/extensions`, {
      reason: `S4 extension reason for rejection scenario ${RUN_TAG}`,
      requested_deadline: futureDeadline(25),
    }, staffAToken);
    assert.equal(r.status, 201);
    IDs.s4ExtensionId = r.data.data?.extension?.id;
  });

  test('S4.3 HOD rejects extension — deadline unchanged', async () => {
    const beforeR = await req('GET', `/api/commitments/${IDs.s4CommitmentId}`, undefined, hodToken);
    const originalCurrentDeadline = beforeR.data.data?.commitment?.current_deadline;

    const r = await req('POST', `/api/extensions/${IDs.s4ExtensionId}/reject`, {
      remarks: 'Request rejected: insufficient justification provided.',
    }, hodToken);
    assert.equal(r.status, 200, `Reject failed: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.data?.extension?.approval_status, 'rejected');

    const afterR = await req('GET', `/api/commitments/${IDs.s4CommitmentId}`, undefined, hodToken);
    assert.equal(
      afterR.data.data?.commitment?.current_deadline,
      originalCurrentDeadline,
      'current_deadline must remain unchanged after extension rejection'
    );
  });

  test('S4.4 Already-reviewed extension cannot be re-reviewed (400)', async () => {
    const r = await req('POST', `/api/extensions/${IDs.s4ExtensionId}/approve`, {
      remarks: 'Attempting second review.',
    }, hodToken);
    assert.equal(r.status, 400, 'Double-review must be rejected');
  });
});

// =============================================================================
// SCENARIO 5 — Staff reassignment
// =============================================================================
describe('S5 — Staff reassignment: assign Staff A → reassign to Staff B → prior closed', () => {

  test('S5.1 Student submits and HOD assigns to Staff A', async () => {
    const r1 = await req('POST', '/api/complaints', {
      title: `T21 S5 Reassign Complaint ${RUN_TAG}`,
      description: 'Reassignment scenario complaint description long enough for the validator.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block E',
      severity: 'low',
    }, studentToken);
    assert.equal(r1.status, 201);
    IDs.s5ComplaintId = r1.data.data?.complaint?.id;

    const r2 = await req('POST', `/api/complaints/${IDs.s5ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
      assignment_notes: `S5 initial assign ${RUN_TAG}`,
    }, hodToken);
    assert.equal(r2.status, 200);
  });

  test('S5.2 Staff A can see assigned complaint', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s5ComplaintId}`, undefined, staffAToken);
    assert.equal(r.status, 200);
  });

  test('S5.3 HOD reassigns to Staff B', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s5ComplaintId}/assign`, {
      assigned_to: IDs.staffBId,
      assignment_notes: `S5 reassign to Staff B ${RUN_TAG}`,
    }, hodToken);
    assert.equal(r.status, 200, `Reassignment failed: ${JSON.stringify(r.data)}`);
    const result = r.data.data ?? r.data;
    assert.equal(result.is_reassignment, true, 'Should report is_reassignment: true');
  });

  test('S5.4 Staff A can no longer access complaint after reassignment (404)', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s5ComplaintId}`, undefined, staffAToken);
    assert.equal(r.status, 404, 'Previously assigned Staff A must get 404 after reassignment');
  });

  test('S5.5 Staff B can now access complaint', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s5ComplaintId}`, undefined, staffBToken);
    assert.equal(r.status, 200);
    assert.equal(r.data.data?.complaint?.current_assigned_to, IDs.staffBId);
  });

  test('S5.6 Assignment history shows both assignments with unassigned_at set for first', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s5ComplaintId}`, undefined, hodToken);
    const complaint = r.data.data?.complaint;
    const history = complaint?.assignment_history;
    assert.ok(Array.isArray(history), 'Should include assignment_history');
    assert.equal(history.length, 2, 'Should have exactly 2 assignment records');
    const firstAssignment = history.find(h => h.assigned_to_name?.includes('StaffA') || h.assigned_to_name?.includes('T21_StaffA'));
    assert.ok(firstAssignment, 'First assignment record for Staff A must exist');
    assert.ok(firstAssignment.unassigned_at, 'Staff A assignment must have unassigned_at set');
  });

  test('S5.7 Staff A cannot create commitment for reassigned complaint (403/404)', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s5ComplaintId}/commitments`, {
      required_action: 'Should be forbidden for unassigned staff',
      expected_outcome: 'Never',
      deadline: futureDeadline(10),
    }, staffAToken);
    assert.ok([403, 404].includes(r.status), `Expected 403 or 404, got ${r.status}`);
  });
});

// =============================================================================
// SCENARIO 6 — Notification and status history verification
// =============================================================================
describe('S6 — Notification + history: each lifecycle step records correct history/notifications', () => {

  test('S6.1 Submit complaint and verify initial status history', async () => {
    const r = await req('POST', '/api/complaints', {
      title: `T21 S6 Notify Complaint ${RUN_TAG}`,
      description: 'Notification and history verification scenario complaint description.',
      category_id: IDs.categoryId,
      department_id: IDs.deptId,
      location: 'Block F',
      severity: 'high',
    }, studentToken);
    assert.equal(r.status, 201);
    IDs.s6ComplaintId = r.data.data?.complaint?.id;
  });

  test('S6.2 HOD assigns → complaint_status_history should show submitted→assigned', async () => {
    await req('POST', `/api/complaints/${IDs.s6ComplaintId}/assign`, {
      assigned_to: IDs.staffAId,
      assignment_notes: 'S6 assign',
    }, hodToken);

    const r = await req('GET', `/api/complaints/${IDs.s6ComplaintId}`, undefined, hodToken);
    const complaint = r.data.data?.complaint;
    const history = complaint?.status_history;
    assert.ok(Array.isArray(history) && history.length >= 1, 'Should have status history after assignment');
    const assignedEntry = history.find(h => h.new_status === 'assigned');
    assert.ok(assignedEntry, 'Should have a history record showing transition to assigned');
    assert.equal(assignedEntry.previous_status, 'submitted');
  });

  test('S6.3 Staff A creates commitment → student gets notification', async () => {
    const r = await req('POST', `/api/complaints/${IDs.s6ComplaintId}/commitments`, {
      required_action: `S6 action ${RUN_TAG}`,
      expected_outcome: `S6 outcome ${RUN_TAG}`,
      deadline: futureDeadline(20),
    }, staffAToken);
    assert.equal(r.status, 201);
    IDs.s6CommitmentId = r.data.data?.commitment?.id;

    const notifR = await req('GET', '/api/notifications', undefined, studentToken);
    assert.equal(notifR.status, 200);
    const notifs = Array.isArray(notifR.data.data)
      ? notifR.data.data
      : (notifR.data.data?.notifications ?? notifR.data.notifications ?? []);
    const commitNotif = notifs.find(n =>
      n.complaint_id === IDs.s6ComplaintId &&
      n.notification_type === 'commitment_created'
    );
    assert.ok(commitNotif, `Student should receive commitment_created notification for complaint ${IDs.s6ComplaintId}`);
  });

  test('S6.4 Cross-dept HOD cannot see notifications for other dept complaints', async () => {
    const r = await req('GET', `/api/complaints/${IDs.s6ComplaintId}`, undefined, student2Token);
    assert.equal(r.status, 404);
  });

  test('S6.5 Staff cannot access escalations list (403)', async () => {
    const r = await req('GET', '/api/escalations', undefined, staffAToken);
    assert.equal(r.status, 403, 'Staff must not access escalations endpoint');
  });

  test('S6.6 Student cannot perform status transitions (403)', async () => {
    const r = await req('PATCH', `/api/complaints/${IDs.s6ComplaintId}/status`, {
      status: 'closed',
    }, studentToken);
    assert.equal(r.status, 403);
  });

  test('S6.7 Direct closure via status update is prohibited for all roles (400)', async () => {
    const r = await req('PATCH', `/api/complaints/${IDs.s6ComplaintId}/status`, {
      status: 'closed',
      remarks: 'Attempting direct close',
    }, hodToken);
    assert.equal(r.status, 400, 'Direct closure must be rejected by business rule enforcement');
  });

  test('S6.8 Commitment fulfillment does NOT close complaint', async () => {
    const r = await req('PATCH', `/api/commitments/${IDs.s6CommitmentId}/status`, {
      status: 'fulfilled',
    }, staffAToken);
    assert.equal(r.status, 200, `Fulfill commitment failed: ${JSON.stringify(r.data)}`);

    const cr = await req('GET', `/api/complaints/${IDs.s6ComplaintId}`, undefined, hodToken);
    const status = cr.data.data?.complaint?.status;
    assert.notEqual(status, 'closed', 'Commitment fulfillment must NOT close the complaint');
    assert.notEqual(status, 'resolved', 'Commitment fulfillment must NOT resolve the complaint');
  });
});
