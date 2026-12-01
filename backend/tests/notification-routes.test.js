import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

describe('Task 9.3A — Notification API Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;
  const originalPoolGetConnection = pool.getConnection;

  const mockUsers = {
    10: { id: 10, full_name: 'Alice Staff', role: 'Staff', is_active: 1, department_id: 2 },
    20: { id: 20, full_name: 'Bob Student', role: 'Student', is_active: 1, department_id: 2 }
  };

  const mockNotifications = [
    {
      id: 1,
      recipient_user_id: 10,
      complaint_id: 101,
      complaint_code: 'CMP-2026-0001',
      commitment_id: null,
      notification_type: 'complaint_assigned',
      title: 'New Complaint Assigned',
      message: 'Complaint CMP-2026-0001 assigned.',
      is_read: 0,
      created_at: new Date('2026-11-20T10:00:00Z'),
      read_at: null
    },
    {
      id: 2,
      recipient_user_id: 10,
      complaint_id: 102,
      complaint_code: 'CMP-2026-0002',
      commitment_id: 201,
      notification_type: 'commitment_created',
      title: 'Commitment Created',
      message: 'Commitment registered.',
      is_read: 1,
      created_at: new Date('2026-11-20T11:00:00Z'),
      read_at: new Date('2026-11-20T11:30:00Z')
    },
    {
      id: 3,
      recipient_user_id: 20,
      complaint_id: 101,
      complaint_code: 'CMP-2026-0001',
      commitment_id: null,
      notification_type: 'status_updated',
      title: 'Status Updated',
      message: 'Your complaint is in progress.',
      is_read: 0,
      created_at: new Date('2026-11-20T12:00:00Z'),
      read_at: null
    }
  ];

  before(async () => {
    process.env.JWT_SECRET = 'secure_key_for_notification_route_tests_32chars!';

    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params = []) => {
        if (sql.includes('FROM users u') || sql.includes('FROM users WHERE id = ?')) {
          const uId = params[0];
          const user = mockUsers[uId];
          return user ? [[user]] : [[]];
        }
        if (sql.includes('SELECT COUNT(*) AS total FROM notifications n')) {
          const uId = params[0];
          let matched = mockNotifications.filter((n) => n.recipient_user_id === uId);
          if (sql.includes('is_read = FALSE')) {
            matched = matched.filter((n) => !n.is_read);
          }
          return [[{ total: matched.length }]];
        }
        if (sql.includes('SELECT') && sql.includes('FROM notifications n')) {
          const uId = params[0];
          let matched = mockNotifications.filter((n) => n.recipient_user_id === uId);
          if (sql.includes('is_read = FALSE')) {
            matched = matched.filter((n) => !n.is_read);
          }
          return [matched];
        }
        if (sql.includes('SELECT COUNT(*) AS unread_count FROM notifications')) {
          const uId = params[0];
          const count = mockNotifications.filter((n) => n.recipient_user_id === uId && !n.is_read).length;
          return [[{ unread_count: count }]];
        }
        if (sql.includes('FROM notifications WHERE id = ?')) {
          const nId = params[0];
          const matched = mockNotifications.filter((n) => n.id === nId);
          return [matched];
        }
        if (sql.includes('UPDATE notifications SET is_read = TRUE')) {
          return [{ affectedRows: 1 }];
        }
        return [[]];
      }
    };

    pool.getConnection = async () => mockConn;
    pool.query = async (sql, params) => mockConn.query(sql, params);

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

  test('GET /api/notifications without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/notifications`);
    assert.equal(res.status, 401);
  });

  test('GET /api/notifications returns 200 with paginated list for authenticated user', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/notifications`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.notifications.length, 2);
    assert.ok(data.data.pagination);
  });

  test('GET /api/notifications/unread-count returns 200 with unread count', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/notifications/unread-count`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.unread_count, 1);
  });

  test('PATCH /api/notifications/:id/read marks notification as read', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/notifications/1/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.data.notification.is_read, true);
  });

  test('PATCH /api/notifications/:id/read on another user notification returns 404 Not Found', async () => {
    const token = signToken({ userId: 20, roleName: 'Student' });
    // Notification 1 belongs to user 10
    const res = await fetch(`${baseUrl}/api/notifications/1/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 404);
  });

  test('PATCH /api/notifications/mark-all-read marks all unread for user', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/notifications/mark-all-read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.ok(data.data.updated_count !== undefined);
  });

  test('GET /api/notifications rejects invalid pagination parameter with 400 Bad Request', async () => {
    const token = signToken({ userId: 10, roleName: 'Staff' });
    const res = await fetch(`${baseUrl}/api/notifications?page=invalid`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 400);
  });
});
