import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

describe('Deadline Extension API Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;
  const originalPoolGetConnection = pool.getConnection;

  const baseNow = Date.now();
  const toMysqlDateTime = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const currentDeadlineIso = toMysqlDateTime(baseNow + 7 * 24 * 60 * 60 * 1000);
  const laterDeadlineIso = toMysqlDateTime(baseNow + 14 * 24 * 60 * 60 * 1000);

  // Users setup
  const staffUser = {
    id: 10,
    full_name: 'Staff Assigned',
    email: 'staff@campus.edu',
    is_active: 1,
    student_identifier: null,
    department_id: 2,
    role: 'Staff',
    department_name: 'Civil Works'
  };

  const otherStaffUser = {
    id: 11,
    full_name: 'Staff Unassigned',
    email: 'other.staff@campus.edu',
    is_active: 1,
    student_identifier: null,
    department_id: 2,
    role: 'Staff',
    department_name: 'Civil Works'
  };

  const studentUser = {
    id: 50,
    full_name: 'Student Owner',
    email: 'student@campus.edu',
    is_active: 1,
    student_identifier: 'STD-101',
    department_id: 2,
    role: 'Student',
    department_name: 'Civil Works'
  };

  const otherStudentUser = {
    id: 51,
    full_name: 'Other Student',
    email: 'other.student@campus.edu',
    is_active: 1,
    student_identifier: 'STD-102',
    department_id: 2,
    role: 'Student',
    department_name: 'Civil Works'
  };

  const hodUser = {
    id: 20,
    full_name: 'HOD Dept 2',
    email: 'hod@campus.edu',
    is_active: 1,
    student_identifier: null,
    department_id: 2,
    role: 'Department Head',
    department_name: 'Civil Works'
  };

  const crossDeptHodUser = {
    id: 21,
    full_name: 'HOD Dept 9',
    email: 'cross.hod@campus.edu',
    is_active: 1,
    student_identifier: null,
    department_id: 9,
    role: 'Department Head',
    department_name: 'Electrical Engineering'
  };

  const adminUser = {
    id: 1,
    full_name: 'Global Administrator',
    email: 'admin@campus.edu',
    is_active: 1,
    student_identifier: null,
    department_id: null,
    role: 'Administrator',
    department_name: null
  };

  const inactiveUser = {
    id: 99,
    full_name: 'Deactivated User',
    email: 'inactive@campus.edu',
    is_active: 0,
    student_identifier: null,
    department_id: 2,
    role: 'Staff',
    department_name: 'Civil Works'
  };

  const allUsers = [
    staffUser,
    otherStaffUser,
    studentUser,
    otherStudentUser,
    hodUser,
    crossDeptHodUser,
    adminUser,
    inactiveUser
  ];

  // In-memory mock tables for route-level simulation
  let mockCommitments = [];
  let mockExtensions = [];
  let autoExtensionId = 200;

  before(async () => {
    process.env.JWT_SECRET = 'secure_test_key_for_extension_route_tests_32chars!';

    // Mock pool.query and pool.getConnection to prevent live database connections
    pool.query = async (sql, params) => {
      // 1. Authenticate user query
      if (typeof sql === 'string' && sql.includes('FROM users u') && sql.includes('WHERE u.id = ?')) {
        const userId = params[0];
        const u = allUsers.find((x) => x.id === userId);
        return [u ? [u] : []];
      }

      // 2. Extension review queue count
      if (typeof sql === 'string' && sql.includes('COUNT(de.id) AS total')) {
        return [[{ total: mockExtensions.length }]];
      }

      // 3. Extension review queue data
      if (typeof sql === 'string' && sql.includes('FROM deadline_extensions de') && sql.includes('ORDER BY de.requested_at DESC')) {
        if (sql.includes('WHERE de.commitment_id = ?')) {
          const commitmentId = params[0];
          const matched = mockExtensions.filter((e) => e.commitment_id === commitmentId);
          return [matched];
        }

        // Check department filter for HOD
        let rows = [...mockExtensions];
        if (params && params.includes(2)) {
          // HOD dept 2
          rows = rows.filter((r) => r.responsible_department_id === 2 || r.complaint_department_id === 2);
        }
        return [rows];
      }

      // 4. Extension by ID
      if (typeof sql === 'string' && sql.includes('WHERE de.id = ?')) {
        const extensionId = params[0];
        const row = mockExtensions.find((e) => e.id === extensionId);
        return [row ? [row] : []];
      }

      // 5. Parent commitment check for getExtensionsForCommitment
      if (typeof sql === 'string' && sql.includes('FROM commitments cm') && sql.includes('WHERE cm.id = ?') && !sql.includes('FOR UPDATE')) {
        const commitmentId = params[0];
        const row = mockCommitments.find((c) => c.id === commitmentId);
        return [row ? [row] : []];
      }

      return [[]];
    };

    pool.getConnection = async () => {
      return {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql, params) => {
          // Lock parent commitment
          if (sql.includes('FROM commitments cm') && sql.includes('FOR UPDATE')) {
            const commitmentId = params[0];
            const found = mockCommitments.find((c) => c.id === commitmentId);
            return [found ? [found] : []];
          }

          // Check pending extensions
          if (sql.includes('FROM deadline_extensions') && sql.includes("approval_status = 'pending'") && sql.includes('FOR UPDATE')) {
            const commitmentId = params[0];
            const pending = mockExtensions.filter(
              (e) => e.commitment_id === commitmentId && e.approval_status === 'pending'
            );
            return [pending];
          }

          // Lock extension
          if (sql.includes('FROM deadline_extensions') && sql.includes('WHERE id = ?') && sql.includes('FOR UPDATE')) {
            const extensionId = params[0];
            const found = mockExtensions.find((e) => e.id === extensionId);
            return [found ? [found] : []];
          }

          // Insert extension
          if (sql.includes('INSERT INTO deadline_extensions')) {
            const [commitment_id, previous_deadline, requested_deadline, reason, requested_by] = params;
            const newId = ++autoExtensionId;
            const newRow = {
              id: newId,
              commitment_id,
              complaint_id: 50,
              complaint_code: 'CMP-2026-101',
              complaint_title: 'Water pipe leak',
              student_id: 50,
              responsible_user_id: 10,
              responsible_user_name: 'Staff Assigned',
              responsible_department_id: 2,
              responsible_department_name: 'Civil Works',
              complaint_department_id: 2,
              complaint_assigned_to: 10,
              previous_deadline,
              requested_deadline,
              reason,
              requested_by,
              requested_by_name: 'Staff Assigned',
              requested_by_email: 'staff@campus.edu',
              approved_by: null,
              approved_by_name: null,
              approval_status: 'pending',
              approval_remarks: null,
              requested_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
              reviewed_at: null
            };
            mockExtensions.push(newRow);
            return [{ insertId: newId }];
          }

          // Update extension
          if (sql.includes('UPDATE deadline_extensions')) {
            const [approved_by, approval_remarks, id] = params;
            const isApproved = sql.includes("'approved'");
            const target = mockExtensions.find((e) => e.id === id);
            if (target) {
              target.approval_status = isApproved ? 'approved' : 'rejected';
              target.approved_by = approved_by;
              target.approval_remarks = approval_remarks;
            }
            return [{ affectedRows: 1 }];
          }

          // Update commitment
          if (sql.includes('UPDATE commitments')) {
            const [newCurrentDeadline, id] = params;
            const target = mockCommitments.find((c) => c.id === id);
            if (target) {
              target.current_deadline = newCurrentDeadline;
            }
            return [{ affectedRows: 1 }];
          }

          // Audit log
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 999 }];
          }

          return [[]];
        }
      };
    };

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
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    // Reset standard in-memory test data before each test
    mockCommitments = [
      {
        id: 100,
        complaint_id: 50,
        responsible_user_id: 10,
        responsible_department_id: 2,
        original_deadline: currentDeadlineIso,
        current_deadline: currentDeadlineIso,
        status: 'active',
        student_id: 50,
        complaint_department_id: 2,
        complaint_assigned_to: 10
      }
    ];

    mockExtensions = [
      {
        id: 201,
        commitment_id: 100,
        complaint_id: 50,
        complaint_code: 'CMP-2026-101',
        complaint_title: 'Water pipe leak',
        student_id: 50,
        responsible_user_id: 10,
        responsible_user_name: 'Staff Assigned',
        responsible_department_id: 2,
        responsible_department_name: 'Civil Works',
        complaint_department_id: 2,
        complaint_assigned_to: 10,
        previous_deadline: currentDeadlineIso,
        requested_deadline: laterDeadlineIso,
        reason: 'Vendor shipment of pipes delayed',
        requested_by: 10,
        requested_by_name: 'Staff Assigned',
        requested_by_email: 'staff@campus.edu',
        approved_by: null,
        approved_by_name: null,
        approval_status: 'pending',
        approval_remarks: null,
        requested_at: '2026-11-26 01:00:00',
        reviewed_at: null
      }
    ];
  });

  // Helper for auth headers
  function authHeader(user) {
    const token = signToken({ userId: user.id, roleName: user.role });
    return { Authorization: `Bearer ${token}` };
  }

  describe('1. Authentication & Security Middleware Tests', () => {
    test('POST /api/commitments/:id/extensions without token returns 401', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Replacement material procurement delayed'
        })
      });
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.success, false);
      assert.match(data.message, /Authentication required/);
    });

    test('GET /api/extensions with invalid token returns 401', async () => {
      const res = await fetch(`${baseUrl}/api/extensions`, {
        headers: { Authorization: 'Bearer invalid.token.payload' }
      });
      assert.equal(res.status, 401);
    });

    test('Inactive user is rejected with 401 Unauthorized', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201`, {
        headers: authHeader(inactiveUser)
      });
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.match(data.message, /deactivated/);
    });
  });

  describe('2. Request Submission Tests (POST /api/commitments/:id/extensions)', () => {
    test('Assigned Staff submits a valid request successfully (201 Created)', async () => {
      // Clear pending extensions so new request can be placed
      mockExtensions = [];

      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(staffUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Awaiting urgent delivery of cement mixtures'
        })
      });

      assert.equal(res.status, 201);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.data.extension.commitment_id, 100);
      assert.equal(data.data.extension.approval_status, 'pending');
      assert.equal(data.data.extension.requested_by, staffUser.id);
    });

    test('Student cannot submit extension request (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(studentUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Student attempting request'
        })
      });
      assert.equal(res.status, 403);
    });

    test('HOD cannot submit extension request directly (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'HOD attempting request'
        })
      });
      assert.equal(res.status, 403);
    });

    test('Administrator cannot submit extension request directly (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(adminUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Admin attempting request'
        })
      });
      assert.equal(res.status, 403);
    });

    test('Unassigned Staff cannot submit for another person commitment (403 Forbidden)', async () => {
      mockExtensions = [];
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(otherStaffUser) // id 11 !== responsible 10
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Unassigned staff member attempt'
        })
      });
      assert.equal(res.status, 403);
      const data = await res.json();
      assert.match(data.message, /assigned to you/);
    });

    test('Invalid commitment ID returns 400 Bad Request', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/invalid-id/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(staffUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Valid reason exceeding ten chars'
        })
      });
      assert.equal(res.status, 400);
      const data = await res.json();
      assert.match(data.message, /positive integer/);
    });

    test('Missing or short reason returns 400 Bad Request', async () => {
      mockExtensions = [];
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(staffUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Short'
        })
      });
      assert.equal(res.status, 400);
    });

    test('Duplicate pending request returns 409 Conflict', async () => {
      // mockExtensions already has a pending extension (id 201)
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(staffUser)
        },
        body: JSON.stringify({
          requested_deadline: laterDeadlineIso,
          reason: 'Second extension request while first pending'
        })
      });
      assert.equal(res.status, 409);
      const data = await res.json();
      assert.match(data.message, /already pending review/);
    });
  });

  describe('3. Approval and Rejection Tests (POST /api/extensions/:id/approve & reject)', () => {
    test('HOD approves an extension in their department (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({ remarks: 'HOD approval confirmed' })
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.data.extension.approval_status, 'approved');
      assert.equal(data.data.extension.approved_by, hodUser.id);
      assert.equal(data.data.extension.current_deadline, laterDeadlineIso);
    });

    test('Administrator approves an extension across departments (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(adminUser)
        },
        body: JSON.stringify({ remarks: 'Admin override approval' })
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.data.extension.approval_status, 'approved');
    });

    test('HOD cannot approve another department extension (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(crossDeptHodUser) // dept 9 !== commitment dept 2
        },
        body: JSON.stringify({ remarks: 'Cross dept approval' })
      });

      assert.equal(res.status, 403);
      const data = await res.json();
      assert.match(data.message, /within their department/);
    });

    test('Requester cannot approve their own request (403 Forbidden - 4 Eyes Principle)', async () => {
      // HOD user (id: 20) submitted the request
      mockExtensions[0].requested_by = hodUser.id;

      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({ remarks: 'Self approval attempt' })
      });

      assert.equal(res.status, 403);
      const data = await res.json();
      assert.match(data.message, /prohibited from approving their own/);
    });

    test('Staff cannot approve extension requests (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(staffUser)
        },
        body: JSON.stringify({ remarks: 'Staff approval' })
      });
      assert.equal(res.status, 403);
    });

    test('Student cannot approve extension requests (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(studentUser)
        },
        body: JSON.stringify({ remarks: 'Student approval' })
      });
      assert.equal(res.status, 403);
    });

    test('Rejection requires meaningful remarks (400 Bad Request)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({ remarks: 'No' }) // < 5 chars
      });

      assert.equal(res.status, 400);
      const data = await res.json();
      assert.equal(data.success, false);
      assert.match(JSON.stringify(data), /meaningful remarks/);
    });

    test('Valid rejection leaves deadlines unchanged (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201/reject`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({
          remarks: 'Rejected: Standard procedure does not permit extensions for this category'
        })
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.equal(data.data.extension.approval_status, 'rejected');
      assert.equal(data.data.extension.current_deadline, currentDeadlineIso);
      assert.equal(data.data.extension.original_deadline, currentDeadlineIso);
    });

    test('Already reviewed requests cannot be reviewed again (400 Bad Request)', async () => {
      // Mark as approved first
      mockExtensions[0].approval_status = 'approved';

      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({ remarks: 'Second approval' })
      });

      assert.equal(res.status, 400);
      const data = await res.json();
      assert.match(data.message, /Only pending requests can be approved/);
    });

    test('Stale deadline returns 409 Conflict', async () => {
      // Modify commitment current_deadline out of band so it no longer matches previous_deadline
      mockCommitments[0].current_deadline = '2026-11-30 12:00:00';

      const res = await fetch(`${baseUrl}/api/extensions/201/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeader(hodUser)
        },
        body: JSON.stringify({ remarks: 'Approving stale request' })
      });

      assert.equal(res.status, 409);
      const data = await res.json();
      assert.match(data.message, /Stale extension request/);
    });
  });

  describe('4. Read and Privacy Tests', () => {
    test('Student sees only their own complaint extension history (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        headers: authHeader(studentUser)
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.ok(Array.isArray(data.data.extensions));
      assert.equal(data.data.extensions.length, 1);
    });

    test('Student cannot access extension details for another student complaint (404 Not Found)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201`, {
        headers: authHeader(otherStudentUser) // student 51 !== owner 50
      });

      assert.equal(res.status, 404);
      const data = await res.json();
      assert.equal(data.success, false);
      assert.match(data.message, /not found/i);
    });

    test('Staff sees extension history for assigned commitment (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        headers: authHeader(staffUser)
      });
      assert.equal(res.status, 200);
    });

    test('Unassigned Staff cannot access extension history for unassigned commitment (403 Forbidden)', async () => {
      const res = await fetch(`${baseUrl}/api/commitments/100/extensions`, {
        headers: authHeader(otherStaffUser)
      });
      assert.equal(res.status, 403);
    });

    test('HOD views review queue for their department (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions`, {
        headers: authHeader(hodUser)
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.ok(Array.isArray(data.data));
      assert.ok(data.pagination);
    });

    test('Administrator views global review queue (200 OK)', async () => {
      const res = await fetch(`${baseUrl}/api/extensions?status=all&limit=10&page=1`, {
        headers: authHeader(adminUser)
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.success, true);
      assert.ok(Array.isArray(data.data));
      assert.equal(data.pagination.page, 1);
      assert.equal(data.pagination.limit, 10);
    });

    test('Student and Staff are blocked from review queue (403 Forbidden)', async () => {
      const resStudent = await fetch(`${baseUrl}/api/extensions`, {
        headers: authHeader(studentUser)
      });
      assert.equal(resStudent.status, 403);

      const resStaff = await fetch(`${baseUrl}/api/extensions`, {
        headers: authHeader(staffUser)
      });
      assert.equal(resStaff.status, 403);
    });

    test('Individual extension details returns sanitized response without internal keys', async () => {
      const res = await fetch(`${baseUrl}/api/extensions/201`, {
        headers: authHeader(staffUser)
      });

      assert.equal(res.status, 200);
      const data = await res.json();
      const ext = data.data.extension;

      assert.equal(ext.id, 201);
      assert.equal(ext.commitment_id, 100);
      assert.equal(ext.complaint_id, 50);
      assert.equal(ext.complaint_code, 'CMP-2026-101');
      assert.equal(ext.approval_status, 'pending');

      // Security assertions: Sensitive control keys must not be leaked
      assert.equal(ext.student_id, undefined, 'student_id must be sanitized');
      assert.equal(ext.complaint_department_id, undefined, 'complaint_department_id must be sanitized');
      assert.equal(ext.complaint_assigned_to, undefined, 'complaint_assigned_to must be sanitized');
      assert.equal(ext.password_hash, undefined, 'password_hash must never be present');
    });
  });
});
