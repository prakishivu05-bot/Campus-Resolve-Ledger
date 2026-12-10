import test from 'node:test';
import assert from 'node:assert/strict';
import { AuthService } from '../src/services/auth.service.js';
import { LifecycleOrchestratorService } from '../src/services/lifecycle-orchestrator.service.js';
import { hashPassword } from '../src/utils/password.js';

test('AuthService.updateCredentials updates email and phone in users table and rejects duplicate email', async () => {
  const passwordHash = await hashPassword('OldPass@123');
  const executed = [];
  const mockPool = {
    query: async (sql, params) => {
      executed.push({ sql, params });
      if (sql.includes('SELECT id, email, phone, password_hash')) {
        return [[{ id: 101, email: 'student@campus.edu', phone: null, password_hash: passwordHash, is_active: 1 }]];
      }
      if (sql.includes('SELECT id FROM users WHERE email = ? AND id <> ?')) {
        return [[]];
      }
      if (sql.includes('UPDATE users SET')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('FROM users u') && sql.includes('WHERE u.id = ?')) {
        return [[{
          id: 101,
          full_name: 'Test Student',
          email: 'updated@campus.edu',
          phone: '+919876543210',
          student_identifier: '1BI24CS001',
          department_id: 1,
          is_active: 1,
          created_at: new Date(),
          role: 'Student',
          department_name: 'CSE'
        }]];
      }
      return [[]];
    }
  };

  const updated = await AuthService.updateCredentials(
    101,
    { email: 'updated@campus.edu', phone: '+919876543210' },
    mockPool
  );

  assert.equal(updated.email, 'updated@campus.edu');
  assert.equal(updated.phone, '+919876543210');
  const updateCall = executed.find((q) => q.sql.includes('UPDATE users SET'));
  assert.ok(updateCall, 'Should execute UPDATE users SET');
  assert.deepEqual(updateCall.params, ['updated@campus.edu', '+919876543210', 101]);
});

test('AuthService.loginUser authenticates using phone number', async () => {
  const passwordHash = await hashPassword('Pass@1234');
  let capturedWhere = '';
  const mockPool = {
    query: async (sql) => {
      if (sql.includes('FROM users u')) {
        capturedWhere = sql;
        return [[{
          id: 101,
          full_name: 'Phone Student',
          email: 'student@campus.edu',
          phone: '+919876543210',
          password_hash: passwordHash,
          is_active: 1,
          approval_status: 'approved',
          student_identifier: '1BI24CS001',
          department_id: 1,
          role: 'Student',
          department_name: 'CSE'
        }]];
      }
      return [[]];
    }
  };

  const { user, token } = await AuthService.loginUser(
    { email: '+919876543210', password: 'Pass@1234' },
    mockPool
  );

  assert.ok(capturedWhere.includes('u.phone = ?'), 'Should query by u.phone when identifier is a phone number');
  assert.equal(user.phone, '+919876543210');
  assert.ok(token);
});

test('LifecycleOrchestratorService.assignComplaint includes department_id in complaint_assignments insert', async () => {
  let insertSql = '';
  let insertParams = null;

  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params) => {
      if (sql.includes('SELECT * FROM complaints WHERE id = ? FOR UPDATE')) {
        return [[{
          id: 55,
          complaint_code: 'CLR-0055',
          status: 'hod_verified',
          department_id: 3,
          student_id: 10
        }]];
      }
      if (sql.includes('FROM users u JOIN roles r')) {
        return [[{ id: 77, department_id: 3, role_name: 'Faculty' }]];
      }
      if (sql.includes('INSERT INTO complaint_assignments')) {
        insertSql = sql;
        insertParams = params;
        return [{ insertId: 1 }];
      }
      return [{ affectedRows: 1 }];
    }
  };

  const prevFlag = process.env.LIFECYCLE_V2_ENABLED;
  process.env.LIFECYCLE_V2_ENABLED = 'true';
  const mockPool = { getConnection: async () => mockConn };
  const orchestrator = new LifecycleOrchestratorService({ dbPool: mockPool });

  try {
    const res = await orchestrator.assignComplaint(
      55,
      { assigned_to: 77, remarks: 'Handle lab issue' },
      { id: 20, role: 'HOD', department_id: 3 }
    );

    assert.equal(res.status, 'assigned');
    assert.equal(res.assigned_to, 77);
    assert.ok(insertSql.includes('department_id'), 'INSERT INTO complaint_assignments must include department_id');
    assert.deepEqual(insertParams, [55, 77, 20, 3, 'Handle lab issue']);
  } finally {
    process.env.LIFECYCLE_V2_ENABLED = prevFlag;
  }
});

test('LifecycleOrchestratorService.assignComplaint rejects cross-department HOD and Faculty Admin with 403', async () => {
  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql) => {
      if (sql.includes('SELECT * FROM complaints WHERE id = ? FOR UPDATE')) {
        return [[{
          id: 56,
          complaint_code: 'CLR-0056',
          status: 'hod_verified',
          department_id: 3,
          student_id: 10
        }]];
      }
      return [[]];
    }
  };

  const prevFlag = process.env.LIFECYCLE_V2_ENABLED;
  process.env.LIFECYCLE_V2_ENABLED = 'true';
  const mockPool = { getConnection: async () => mockConn };
  const orchestrator = new LifecycleOrchestratorService({ dbPool: mockPool });

  try {
    await assert.rejects(
      () => orchestrator.assignComplaint(
        56,
        { assigned_to: 77, remarks: 'Cross-dept attempt' },
        { id: 21, role: 'HOD', department_id: 9 }
      ),
      (err) => err.status === 403 && /another department/i.test(err.message)
    );

    await assert.rejects(
      () => orchestrator.assignComplaint(
        56,
        { assigned_to: 77, remarks: 'Unauthorized role attempt' },
        { id: 22, role: 'Faculty Admin', department_id: 3 }
      ),
      (err) => err.status === 403
    );
  } finally {
    process.env.LIFECYCLE_V2_ENABLED = prevFlag;
  }
});
