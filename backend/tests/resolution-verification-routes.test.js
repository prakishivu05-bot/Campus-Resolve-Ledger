import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { RESOLUTION_UPLOAD_DIR } from '../src/middleware/upload.js';

describe('Task 8.2B — Resolution Verification API Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;
  const originalPoolGetConnection = pool.getConnection;

  const mockUsers = {
    50: { id: 50, full_name: 'Student Dave', role: 'Student', is_active: 1, department_id: 2 },
    51: { id: 51, full_name: 'Student Eve', role: 'Student', is_active: 1, department_id: 2 },
    10: { id: 10, full_name: 'Staff Alice', role: 'Staff', is_active: 1, department_id: 2 },
    11: { id: 11, full_name: 'Staff Bob', role: 'Staff', is_active: 1, department_id: 2 },
    20: { id: 20, full_name: 'HOD Carol', role: 'Department Head', is_active: 1, department_id: 2 },
    21: { id: 21, full_name: 'HOD Dan', role: 'Department Head', is_active: 1, department_id: 9 },
    1: { id: 1, full_name: 'Admin Frank', role: 'Administrator', is_active: 1, department_id: null }
  };

  const mockComplaint = {
    id: 1,
    complaint_code: 'CMP-2026-0001',
    student_id: 50,
    department_id: 2,
    status: 'awaiting_verification',
    current_assigned_to: 10
  };

  const mockResolution = {
    id: 101,
    complaint_id: 1,
    commitment_id: 88,
    submitted_by: 10,
    submitter_name: 'Staff Alice',
    submitter_email: 'alice@campus.edu',
    resolution_description: 'Electrical breaker successfully replaced and tested.',
    status: 'submitted',
    submitted_at: new Date('2026-11-20T10:00:00Z')
  };

  let testEvidencePath;
  const testEvidenceFilename = 'route-test-evidence.png';

  before(async () => {
    process.env.JWT_SECRET = 'secure_test_key_for_resolution_route_tests_32chars!';

    testEvidencePath = path.join(RESOLUTION_UPLOAD_DIR, testEvidenceFilename);
    fs.writeFileSync(testEvidencePath, 'PNG_MOCK_BYTES');

    const mockAttachment = {
      id: 501,
      resolution_id: 101,
      original_filename: 'evidence.png',
      stored_filename: testEvidenceFilename,
      mime_type: 'image/png',
      file_size: 14,
      storage_path: `uploads/resolutions/${testEvidenceFilename}`,
      uploaded_at: new Date('2026-11-20T10:00:00Z')
    };

    const mockVerifications = [
      {
        id: 701,
        resolution_id: 101,
        verified_by: 50,
        verifier_name: 'Student Dave',
        verification_status: 'accepted',
        remarks: 'Confirmed working',
        verified_at: new Date('2026-11-21T10:00:00Z')
      }
    ];

    // Mock pool for both authenticate middleware and resolution database queries
    const mockConnection = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        if (sql.includes('FROM users u')) {
          const userId = params[0];
          const user = mockUsers[userId];
          return user ? [[user]] : [[]];
        }
        if (sql.includes('FROM complaints c') || sql.includes('FROM complaints')) {
          return [[mockComplaint]];
        }
        if (sql.includes('FROM resolutions r') || sql.includes('FROM resolutions')) {
          return [[mockResolution]];
        }
        if (sql.includes('FROM attachments')) {
          return [[mockAttachment]];
        }
        if (sql.includes('FROM resolution_verifications')) {
          return [[mockVerifications]];
        }
        if (sql.includes('UPDATE resolutions') || sql.includes('UPDATE complaints')) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO resolution_verifications')) {
          return [{ insertId: 801 }];
        }
        if (sql.includes('INSERT INTO complaint_status_history')) {
          return [{ insertId: 901 }];
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          return [{ insertId: 991 }];
        }
        return [[]];
      }
    };

    pool.getConnection = async () => mockConnection;
    pool.query = async (sql, params) => mockConnection.query(sql, params);

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    pool.query = originalPoolQuery;
    pool.getConnection = originalPoolGetConnection;
    if (fs.existsSync(testEvidencePath)) {
      try {
        fs.unlinkSync(testEvidencePath);
      } catch {}
    }
    await new Promise((resolve) => server.close(resolve));
  });

  // -------------------------------------------------------------------------
  // GET /api/complaints/:id/resolutions
  // -------------------------------------------------------------------------
  test('GET /api/complaints/:id/resolutions without token returns 401', async () => {
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`);
    assert.equal(res.status, 401);
  });

  test('GET /api/complaints/:id/resolutions with owning Student returns 200', async () => {
    const token = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.resolutions.length, 1);
    assert.equal(data.data.resolutions[0].submitted_by.email, undefined, 'Student response must omit submitter email');
    assert.ok(data.data.resolutions[0].submitted_by.id, 'Student response must include submitter ID');
    assert.ok(data.data.resolutions[0].submitted_by.full_name, 'Student response must include submitter name');
  });

  // -------------------------------------------------------------------------
  // GET /api/resolutions/:id
  // -------------------------------------------------------------------------
  test('GET /api/resolutions/:id without token returns 401', async () => {
    const res = await fetch(`${baseUrl}/api/resolutions/101`);
    assert.equal(res.status, 401);
  });

  test('GET /api/resolutions/:id with owning Student returns 200 and omits submitter email', async () => {
    const token = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.resolution.id, 101);
    assert.equal(data.data.resolution.submitted_by.email, undefined, 'Student response must omit submitter email');
    assert.equal(data.data.resolution.submitted_by.full_name, 'Staff Alice');
    assert.equal(data.data.resolution.evidence[0].storage_path, undefined, 'Must not expose internal storage_path');
  });

  test('GET /api/resolutions/:id with Staff returns 200 and includes submitter email for internal accountability', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/resolutions/101`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.resolution.id, 101);
    assert.equal(data.data.resolution.submitted_by.email, 'alice@campus.edu', 'Staff response must include submitter email');
  });

  // -------------------------------------------------------------------------
  // GET /api/resolutions/:id/attachments/:attachmentId
  // -------------------------------------------------------------------------
  test('GET /api/resolutions/:id/attachments/:attachmentId streams private evidence file', async () => {
    const token = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101/attachments/501`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.ok(res.headers.get('content-disposition').includes('attachment; filename="evidence.png"'));
    const text = await res.text();
    assert.equal(text, 'PNG_MOCK_BYTES');
  });

  // -------------------------------------------------------------------------
  // POST /api/resolutions/:id/verify
  // -------------------------------------------------------------------------
  test('POST /api/resolutions/:id/verify rejects non-student roles with 403 Forbidden', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const resStaff = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`
      },
      body: JSON.stringify({ decision: 'accepted' })
    });
    assert.equal(resStaff.status, 403);

    const hodToken = signToken({ userId: 20, roleName: 'Department Head' });
    const resHOD = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hodToken}`
      },
      body: JSON.stringify({ decision: 'accepted' })
    });
    assert.equal(resHOD.status, 403);

    const adminToken = signToken({ userId: 1, roleName: 'Administrator' });
    const resAdmin = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({ decision: 'accepted' })
    });
    assert.equal(resAdmin.status, 403);
  });

  test('POST /api/resolutions/:id/verify rejects invalid decision enum with 400 Bad Request', async () => {
    const studentToken = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({ decision: 'rejected' }) // Invalid enum
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('POST /api/resolutions/:id/verify rejects dispute with remarks < 15 chars with 400', async () => {
    const studentToken = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({ decision: 'disputed', remarks: 'Not fixed' })
    });
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('POST /api/resolutions/:id/verify accepts valid acceptance from owning Student with 200 OK', async () => {
    const studentToken = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({
        decision: 'accepted',
        remarks: 'Repair verified and fully operational. Thank you!'
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.decision, 'accepted');
    assert.equal(data.data.resolution_status, 'submitted');
    assert.equal(data.data.complaint_status, 'awaiting_verification');
    assert.equal(data.data.dual_confirmation_pending, true);
    assert.equal(data.data.awaiting_role, 'Department Head');
  });

  test('POST /api/resolutions/:id/verify accepts valid dispute from owning Student with 200 OK', async () => {
    const studentToken = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({
        decision: 'disputed',
        remarks: 'The machine is still leaking hydraulic fluid from the lower valve.'
      })
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.decision, 'disputed');
    assert.equal(data.data.complaint_status, 'reopened');
  });

  test('POST /api/resolutions/:id/verify rejects repeated verification request when resolution is already completed (400 Bad Request)', async () => {
    const originalStatus = mockResolution.status;
    mockResolution.status = 'accepted';

    try {
      const studentToken = signToken({ userId: 50, roleName: 'Student' });
      const res = await fetch(`${baseUrl}/api/resolutions/101/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${studentToken}`
        },
        body: JSON.stringify({ decision: 'accepted' })
      });
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.equal(data.success, false);
      assert.ok(data.message.includes('already been accepted'));
    } finally {
      mockResolution.status = originalStatus;
    }
  });
});
