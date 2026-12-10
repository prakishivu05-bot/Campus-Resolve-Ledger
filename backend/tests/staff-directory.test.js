import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

describe('Task 14.1 — Staff Directory API Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;

  const mockUsers = {
    1: { id: 1, full_name: 'Admin User', role: 'Administrator', is_active: 1, department_id: null },
    2: { id: 2, full_name: 'CSE HOD', role: 'Department Head', is_active: 1, department_id: 10 },
    3: { id: 3, full_name: 'ECE HOD', role: 'Department Head', is_active: 1, department_id: 20 },
    4: { id: 4, full_name: 'Prof. Anil (CSE)', role: 'Staff', is_active: 1, department_id: 10 },
    5: { id: 5, full_name: 'Prof. Meera (CSE)', role: 'Staff', is_active: 1, department_id: 10 },
    6: { id: 6, full_name: 'Prof. Rajesh (ECE)', role: 'Staff', is_active: 1, department_id: 20 },
    7: { id: 7, full_name: 'Prof. Inactive (CSE)', role: 'Staff', is_active: 0, department_id: 10 },
    8: { id: 8, full_name: 'Student User', role: 'Student', is_active: 1, department_id: 10 }
  };

  const sampleStaffDbRows = [
    {
      id: 4,
      full_name: 'Prof. Anil (CSE)',
      email: 'anil@college.edu',
      department_id: 10,
      department_name: 'Computer Science',
      is_active: 1,
      password_hash: 'should_never_leak',
      password: 'should_never_leak',
      token: 'should_never_leak'
    },
    {
      id: 5,
      full_name: 'Prof. Meera (CSE)',
      email: 'meera@college.edu',
      department_id: 10,
      department_name: 'Computer Science',
      is_active: 1
    },
    {
      id: 6,
      full_name: 'Prof. Rajesh (ECE)',
      email: 'rajesh@college.edu',
      department_id: 20,
      department_name: 'Electronics',
      is_active: 1
    }
  ];

  before(async () => {
    process.env.JWT_SECRET = 'test-staff-directory-secret-32-chars-long!';
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    pool.query = originalPoolQuery;
    await new Promise((resolve) => server.close(resolve));
  });

  function tokenFor(userId) {
    const user = mockUsers[userId];
    return signToken({
      userId: user.id,
      role: user.role,
      department_id: user.department_id,
      email: `${user.full_name.toLowerCase().replace(/[^a-z]/g, '')}@test.edu`
    });
  }

  // Hook pool.query for tests
  function mockDb() {
    pool.query = async (sql, params = []) => {
      // User authentication query
      if (sql.includes('FROM users') && sql.includes('WHERE u.id = ?')) {
        const u = mockUsers[params[0]];
        if (!u) return [[]];
        return [[{
          id: u.id,
          email: `${u.id}@test.com`,
          full_name: u.full_name,
          role: u.role,
          role_name: u.role,
          department_id: u.department_id,
          department_name: u.department_id === 10 ? 'Computer Science' : 'Electronics',
          is_active: u.is_active,
          student_identifier: null
        }]];
      }

      // Staff directory query (matches StaffService.getStaffDirectory)
      if (
        (sql.includes("WHERE r.role_name IN ('Staff', 'Faculty')") || sql.includes("WHERE r.role_name = 'Staff'")) &&
        sql.includes('u.is_active = 1')
      ) {
        let results = sampleStaffDbRows.filter((r) => r.is_active === 1);
        if (sql.includes('AND (u.department_id = ? OR u.department_id IS NULL)')) {
          const deptId = params[0];
          results = results.filter((r) => r.department_id === deptId || r.department_id === null);
        } else if (sql.includes('AND u.department_id = ?')) {
          const deptId = params[0];
          results = results.filter((r) => r.department_id === deptId);
        }
        return [results];
      }

      return [[]];
    };
  }

  // 1. Authentication & Role Authorization
  describe('1. Authentication & Role Permissions', () => {
    before(() => mockDb());

    test('rejects unauthenticated request with 401', async () => {
      const res = await fetch(`${baseUrl}/api/staff`);
      assert.equal(res.status, 401);
      const data = await res.json();
      assert.equal(data.success, false);
    });

    test('rejects Student role with 403 Forbidden', async () => {
      const token = tokenFor(8); // Student
      const res = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 403);
      const data = await res.json();
      assert.match(data.message, /Access denied/i);
    });

    test('rejects Staff role with 403 Forbidden', async () => {
      const token = tokenFor(4); // Staff
      const res = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 403);
    });
  });

  // 2. Department Head Scoping & Boundary Protection
  describe('2. Department Head Isolation', () => {
    before(() => mockDb());

    test('returns only active staff in HOD own department', async () => {
      const token = tokenFor(2); // CSE HOD (dept 10)
      const res = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.status, 'success');
      assert.equal(json.data.staff.length, 2);
      assert.ok(json.data.staff.every((s) => s.department_id === 10));
      assert.ok(json.data.staff.every((s) => s.is_active === true));
    });

    test('rejects HOD attempting to query another department (cross-department denial)', async () => {
      const token = tokenFor(2); // CSE HOD (dept 10)
      const res = await fetch(`${baseUrl}/api/staff?department_id=20`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 403);
      const data = await res.json();
      assert.match(data.message, /Department Heads can only access staff in their own department/i);
    });

    test('allows HOD query if department_id matches own department', async () => {
      const token = tokenFor(2); // CSE HOD (dept 10)
      const res = await fetch(`${baseUrl}/api/staff?department_id=10`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.staff.length, 2);
    });
  });

  // 3. Administrator Filtering & Data Privacy
  describe('3. Administrator Access & Data Privacy', () => {
    before(() => mockDb());

    test('Administrator can retrieve all active staff across all departments', async () => {
      const token = tokenFor(1); // Administrator
      const res = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.staff.length, 3);
    });

    test('Administrator can filter staff by department_id', async () => {
      const token = tokenFor(1); // Administrator
      const res = await fetch(`${baseUrl}/api/staff?department_id=20`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.staff.length, 1);
      assert.equal(json.data.staff[0].department_id, 20);
      assert.equal(json.data.staff[0].full_name, 'Prof. Rajesh (ECE)');
    });

    test('directory response omits password_hash and sensitive credentials', async () => {
      const token = tokenFor(1);
      const res = await fetch(`${baseUrl}/api/staff`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      const staffMember = json.data.staff[0];

      assert.equal(staffMember.password_hash, undefined);
      assert.equal(staffMember.password, undefined);
      assert.equal(staffMember.token, undefined);
      assert.ok('id' in staffMember);
      assert.ok('full_name' in staffMember);
      assert.ok('department_id' in staffMember);
      assert.ok('department_name' in staffMember);
      assert.ok('is_active' in staffMember);
    });

    test('rejects invalid department_id with 400 Bad Request', async () => {
      const token = tokenFor(1);
      const res = await fetch(`${baseUrl}/api/staff?department_id=-99`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 400);
    });

    test('rejects unexpected query parameters with 400 Bad Request', async () => {
      const token = tokenFor(1);
      const res = await fetch(`${baseUrl}/api/staff?hack=true`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(res.status, 400);
    });
  });
});
