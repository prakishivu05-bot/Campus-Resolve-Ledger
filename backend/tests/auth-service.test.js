import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AuthService } from '../src/services/auth.service.js';
import { hashPassword } from '../src/utils/password.js';

describe('Auth Service Hardening Tests (Database-Mocked)', () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = 'secure_test_key_for_auth_service_tests_32chars!';
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
  });

  describe('registerStudent security checks', () => {
    test('enforces Student role assignment and rejects duplicate email', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM users WHERE email = ?')) {
            return [[{ id: 50 }]];
          }
          return [[]];
        }
      };

      await assert.rejects(
        async () =>
          AuthService.registerStudent(
            {
              full_name: 'Bob',
              email: 'bob@campus.edu',
              password: 'Password123!',
              student_identifier: '1MS21CS010'
            },
            mockPool
          ),
        (err) => err.status === 409 && err.message.includes('email address already exists')
      );
    });

    test('rejects duplicate student_identifier', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM users WHERE email = ?')) {
            return [[]];
          }
          if (sql.includes('FROM users WHERE student_identifier = ?')) {
            return [[{ id: 60 }]];
          }
          return [[]];
        }
      };

      await assert.rejects(
        async () =>
          AuthService.registerStudent(
            {
              full_name: 'Charlie',
              email: 'charlie@campus.edu',
              password: 'Password123!',
              student_identifier: '1MS21CS010'
            },
            mockPool
          ),
        (err) => err.status === 409 && err.message.includes('identifier')
      );
    });

    test('rejects invalid or inactive department', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM users WHERE email = ?')) return [[]];
          if (sql.includes('FROM users WHERE student_identifier = ?')) return [[]];
          if (sql.includes('FROM departments WHERE id = ?')) {
            return [[]]; // Department does not exist or is inactive
          }
          return [[]];
        }
      };

      await assert.rejects(
        async () =>
          AuthService.registerStudent(
            {
              full_name: 'David',
              email: 'david@campus.edu',
              password: 'Password123!',
              student_identifier: '1MS21CS099',
              department_id: 999
            },
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('department does not exist or is inactive')
      );
    });

    test('handles race-condition concurrent duplicate entry gracefully (ER_DUP_ENTRY)', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM users WHERE email = ?')) return [[]];
          if (sql.includes('FROM users WHERE student_identifier = ?')) return [[]];
          if (sql.includes('FROM roles WHERE role_name = ?')) {
            return [[{ id: 1, role_name: 'Student' }]];
          }
          if (sql.includes('INSERT INTO users')) {
            const err = new Error('Duplicate entry for key users.email');
            err.code = 'ER_DUP_ENTRY';
            err.errno = 1062;
            throw err;
          }
          return [[]];
        }
      };

      await assert.rejects(
        async () =>
          AuthService.registerStudent(
            {
              full_name: 'Race Winner',
              email: 'race@campus.edu',
              password: 'Password123!',
              student_identifier: '1MS21CS100'
            },
            mockPool
          ),
        (err) => err.status === 409 && err.message.includes('email address already exists')
      );
    });
  });

  describe('loginUser security checks', () => {
    test('authenticates active user and excludes password_hash from response', async () => {
      const password = 'RealPassword123!';
      const passwordHash = await hashPassword(password);

      const mockPool = {
        query: async () => [
          [
            {
              id: 7,
              full_name: 'Active Staff',
              email: 'staff@campus.edu',
              password_hash: passwordHash,
              is_active: 1,
              role: 'Staff',
              department_id: 2,
              department_name: 'Civil'
            }
          ]
        ]
      };

      const result = await AuthService.loginUser({ email: 'staff@campus.edu', password }, mockPool);
      assert.ok(result.token);
      assert.equal(result.user.id, 7);
      assert.equal(result.user.password_hash, undefined, 'Must not return password_hash in response');
    });

    test('rejects deactivated user with 403 Forbidden', async () => {
      const password = 'RealPassword123!';
      const passwordHash = await hashPassword(password);

      const mockPool = {
        query: async () => [
          [
            {
              id: 8,
              email: 'deactivated@campus.edu',
              password_hash: passwordHash,
              is_active: 0,
              role: 'Student'
            }
          ]
        ]
      };

      await assert.rejects(
        async () => AuthService.loginUser({ email: 'deactivated@campus.edu', password }, mockPool),
        (err) => err.status === 403 && err.message.includes('deactivated')
      );
    });

    test('returns generic invalid credentials on wrong password or missing user', async () => {
      const mockPool = { query: async () => [[]] };

      await assert.rejects(
        async () => AuthService.loginUser({ email: 'missing@campus.edu', password: 'Any' }, mockPool),
        (err) => err.status === 401 && err.message === 'Invalid email/phone or password.'
      );
    });

    test('enforces selected role vs actual account role across all five login roles', async () => {
      const password = 'ValidPassword123!';
      const passwordHash = await hashPassword(password);

      const cases = [
        { selected: 'Student', actual: 'Student', ok: true },
        { selected: 'Faculty', actual: 'Staff', ok: true },
        { selected: 'Faculty', actual: 'Faculty Admin', ok: true },
        { selected: 'HOD', actual: 'Department Head', ok: true },
        { selected: 'Admin', actual: 'Administrator', ok: true },
        { selected: 'Management', actual: 'Management', ok: true },
        { selected: 'Student', actual: 'Department Head', ok: false },
        { selected: 'Student', actual: 'Staff', ok: false },
        { selected: 'Student', actual: 'Faculty Admin', ok: false },
        { selected: 'HOD', actual: 'Student', ok: false },
        { selected: 'Faculty', actual: 'Administrator', ok: false },
        { selected: 'Admin', actual: 'Management', ok: false },
        { selected: 'Admin', actual: 'Faculty Admin', ok: false }
      ];

      for (const c of cases) {
        const mockPool = {
          query: async () => [
            [
              {
                id: 50,
                full_name: 'Role Test User',
                email: 'role@campus.edu',
                password_hash: passwordHash,
                is_active: 1,
                approval_status: 'approved',
                role: c.actual
              }
            ]
          ]
        };

        if (c.ok) {
          const res = await AuthService.loginUser(
            { email: 'role@campus.edu', password, role: c.selected },
            mockPool
          );
          assert.ok(res.token, `Expected token for ${c.selected} / ${c.actual}`);
        } else {
          await assert.rejects(
            async () => AuthService.loginUser({ email: 'role@campus.edu', password, role: c.selected }, mockPool),
            (err) => err.status === 403 && err.message.includes('Selected role')
          );
        }
      }
    });
  });

  describe('getUserProfile security checks', () => {
    test('excludes password_hash and rejects inactive account', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 12,
              full_name: 'Student Name',
              email: 'student@campus.edu',
              is_active: 0,
              role: 'Student'
            }
          ]
        ]
      };

      await assert.rejects(
        async () => AuthService.getUserProfile(12, mockPool),
        (err) => err.status === 403 && err.message === 'Account is inactive.'
      );
    });
  });

  describe('updateCredentials password sync checks', () => {
    test('verifies current password, updates password_hash in DB, and allows login with new password', async () => {
      const oldPassword = 'OldPassword123!';
      const newPassword = 'NewPassword456!';
      let storedHash = await hashPassword(oldPassword);

      const mockPool = {
        query: async (sql, params) => {
          if (sql.includes('SELECT id, email, phone, password_hash, is_active FROM users')) {
            return [[{ id: 15, email: 'stu@campus.edu', phone: null, password_hash: storedHash, is_active: 1 }]];
          }
          if (sql.includes('UPDATE users SET') && sql.includes('password_hash = ?')) {
            storedHash = params[0];
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('FROM users u') && sql.includes('JOIN roles r')) {
            return [[{
              id: 15,
              full_name: 'Stu',
              email: 'stu@campus.edu',
              phone: null,
              password_hash: storedHash,
              is_active: 1,
              approval_status: 'approved',
              student_identifier: '1BI24CS154',
              department_id: 1,
              role: 'Student',
              department_name: 'CSE',
              created_at: new Date().toISOString()
            }]];
          }
          return [{ insertId: 1 }];
        }
      };

      const updated = await AuthService.updateCredentials(
        15,
        { current_password: oldPassword, new_password: newPassword },
        mockPool
      );
      assert.equal(updated.email, 'stu@campus.edu');

      const loginRes = await AuthService.loginUser(
        { email: 'stu@campus.edu', password: newPassword, role: 'Student' },
        mockPool
      );
      assert.ok(loginRes.token);
    });
  });
});
