import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { AuthService } from '../src/services/auth.service.js';
import { hashPassword } from '../src/utils/password.js';

describe('Task 32 — Authentication Activity Auditing Tests', () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = 'secure_test_key_for_auth_audit_tests_32chars!';
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
  });

  test('successful login records login_success audit event without secrets or tokens', async () => {
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const auditInserts = [];

    const mockPool = {
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO audit_logs')) {
          auditInserts.push(params);
          return [{ insertId: 1 }];
        }
        return [
          [
            {
              id: 42,
              full_name: 'Student One',
              email: 'student1@campus.edu',
              password_hash: passwordHash,
              is_active: 1,
              role: 'Student',
              department_id: 1,
              department_name: 'CSE'
            }
          ]
        ];
      }
    };

    const result = await AuthService.loginUser(
      { email: 'student1@campus.edu', password },
      mockPool,
      { ipAddress: '127.0.0.1' }
    );

    assert.ok(result.token);
    assert.equal(auditInserts.length, 1);
    const [actorUserId, entityType, entityId, action, oldValues, newValuesJson, ipAddress] = auditInserts[0];
    assert.equal(actorUserId, 42);
    assert.equal(entityType, 'user');
    assert.equal(entityId, 42);
    assert.equal(action, 'login_success');
    assert.equal(oldValues, null);
    assert.equal(ipAddress, '127.0.0.1');

    const serialized = String(newValuesJson);
    assert.equal(serialized.includes(password), false);
    assert.equal(serialized.includes(passwordHash), false);
    assert.equal(serialized.includes(result.token), false);
    assert.equal(serialized.includes('student1@campus.edu'), false);
    assert.deepEqual(JSON.parse(serialized), { role: 'Student' });
  });

  test('failed login for unknown email and wrong password emit identical non-enumerating audit events', async () => {
    const passwordHash = await hashPassword('CorrectPass123!');
    const unknownInserts = [];
    const wrongPassInserts = [];

    const unknownPool = {
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO audit_logs')) {
          unknownInserts.push(params);
          return [{ insertId: 1 }];
        }
        return [[]];
      }
    };

    const wrongPassPool = {
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO audit_logs')) {
          wrongPassInserts.push(params);
          return [{ insertId: 2 }];
        }
        return [
          [
            {
              id: 99,
              full_name: 'Known User',
              email: 'known@campus.edu',
              password_hash: passwordHash,
              is_active: 1,
              role: 'Staff'
            }
          ]
        ];
      }
    };

    await assert.rejects(
      () => AuthService.loginUser({ email: 'nobody@campus.edu', password: 'WrongPassword1!' }, unknownPool, { ipAddress: '10.0.0.1' }),
      (err) => err.status === 401
    );

    await assert.rejects(
      () => AuthService.loginUser({ email: 'known@campus.edu', password: 'WrongPassword1!' }, wrongPassPool, { ipAddress: '10.0.0.1' }),
      (err) => err.status === 401
    );

    assert.equal(unknownInserts.length, 1);
    assert.equal(wrongPassInserts.length, 1);
    assert.deepEqual(unknownInserts[0], wrongPassInserts[0]);
    assert.equal(unknownInserts[0][0], null); // actor_user_id is null
    assert.equal(unknownInserts[0][1], 'auth');
    assert.equal(unknownInserts[0][2], 0);
    assert.equal(unknownInserts[0][3], 'login_failed');
    assert.deepEqual(JSON.parse(unknownInserts[0][5]), { reason: 'invalid_credentials' });
    assert.equal(String(unknownInserts[0][5]).includes('nobody@campus.edu'), false);
    assert.equal(String(unknownInserts[0][5]).includes('known@campus.edu'), false);
    assert.equal(String(unknownInserts[0][5]).includes('WrongPassword1!'), false);
  });

  test('failed login for inactive account logs account_inactive without secrets', async () => {
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);
    const auditInserts = [];

    const mockPool = {
      query: async (sql, params) => {
        if (sql.includes('INSERT INTO audit_logs')) {
          auditInserts.push(params);
          return [{ insertId: 1 }];
        }
        return [
          [
            {
              id: 77,
              email: 'inactive@campus.edu',
              password_hash: passwordHash,
              is_active: 0,
              role: 'Student'
            }
          ]
        ];
      }
    };

    await assert.rejects(
      () => AuthService.loginUser({ email: 'inactive@campus.edu', password }, mockPool, { ipAddress: '127.0.0.1' }),
      (err) => err.status === 403
    );

    assert.equal(auditInserts.length, 1);
    assert.equal(auditInserts[0][0], 77);
    assert.equal(auditInserts[0][1], 'user');
    assert.equal(auditInserts[0][2], 77);
    assert.equal(auditInserts[0][3], 'login_failed');
    assert.deepEqual(JSON.parse(auditInserts[0][5]), { reason: 'account_inactive' });
  });

  test('student registration records student_registered audit event without password', async () => {
    const auditInserts = [];
    const mockPool = {
      query: async (sql, params) => {
        if (sql.includes('FROM users WHERE email = ?')) return [[]];
        if (sql.includes('FROM users WHERE student_identifier = ?')) return [[]];
        if (sql.includes('FROM departments WHERE id = ?')) return [[{ id: 3, department_name: 'CSE' }]];
        if (sql.includes('FROM roles WHERE role_name = ?')) return [[{ id: 1, role_name: 'Student' }]];
        if (sql.includes('INSERT INTO users')) return [{ insertId: 305 }];
        if (sql.includes('INSERT INTO audit_logs')) {
          auditInserts.push(params);
          return [{ insertId: 9 }];
        }
        return [[]];
      }
    };

    const user = await AuthService.registerStudent(
      {
        full_name: 'New Student',
        email: 'newstudent@campus.edu',
        password: 'RegisterPass123!',
        student_identifier: '1BI24CS099',
        department_id: 3
      },
      mockPool,
      { ipAddress: '127.0.0.2' }
    );

    assert.equal(user.id, 305);
    assert.equal(auditInserts.length, 1);
    assert.equal(auditInserts[0][0], 305);
    assert.equal(auditInserts[0][1], 'user');
    assert.equal(auditInserts[0][2], 305);
    assert.equal(auditInserts[0][3], 'student_registered');
    assert.deepEqual(JSON.parse(auditInserts[0][5]), { role: 'Student', department_id: 3 });
    assert.equal(String(auditInserts[0][5]).includes('RegisterPass123!'), false);
  });

  test('audit logging failure does not compromise login or expose secrets', async () => {
    const password = 'ValidPassword123!';
    const passwordHash = await hashPassword(password);

    const mockPool = {
      query: async (sql) => {
        if (sql.includes('INSERT INTO audit_logs')) {
          throw new Error('Simulated audit_logs write failure');
        }
        return [
          [
            {
              id: 55,
              full_name: 'Resilient User',
              email: 'resilient@campus.edu',
              password_hash: passwordHash,
              is_active: 1,
              role: 'Administrator'
            }
          ]
        ];
      }
    };

    const result = await AuthService.loginUser({ email: 'resilient@campus.edu', password }, mockPool);
    assert.ok(result.token);
    assert.equal(result.user.id, 55);
  });
});
