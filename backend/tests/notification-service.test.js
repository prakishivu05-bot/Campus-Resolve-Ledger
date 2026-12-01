import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { NotificationService } from '../src/services/notification.service.js';

describe('Task 9.3A — Notification Core Service Unit Tests', () => {
  const user1 = { id: 10, full_name: 'Alice Staff', is_active: 1 };
  const user2 = { id: 20, full_name: 'Bob Student', is_active: 1 };
  const complaint1 = { id: 101, complaint_code: 'CMP-2026-0001' };
  const commitment1 = { id: 201 };

  function createMockDb({
    users = [user1, user2],
    complaints = [complaint1],
    commitments = [commitment1],
    notifications = [],
    failOnQuery = null
  } = {}) {
    let txBegun = false;
    let txCommitted = false;
    let txRolledBack = false;
    let connReleased = false;
    const executedQueries = [];
    const notifs = [...notifications];

    const mockConn = {
      beginTransaction: async () => { txBegun = true; },
      commit: async () => { txCommitted = true; },
      rollback: async () => { txRolledBack = true; },
      release: () => { connReleased = true; },
      query: async (sql, params = []) => {
        executedQueries.push({ sql, params });

        if (failOnQuery && sql.includes(failOnQuery)) {
          throw new Error(`Simulated DB failure: ${failOnQuery}`);
        }

        if (sql.includes('FROM users')) {
          const uId = params[0];
          const matched = users.filter((u) => u.id === uId);
          return [matched];
        }
        if (sql.includes('FROM complaints')) {
          const cId = params[0];
          const matched = complaints.filter((c) => c.id === cId);
          return [matched];
        }
        if (sql.includes('FROM commitments')) {
          const cmId = params[0];
          const matched = commitments.filter((cm) => cm.id === cmId);
          return [matched];
        }
        if (sql.includes('INSERT INTO notifications')) {
          const [recId, cmpId, cmtId, nType, title, msg] = params;
          const newId = notifs.length + 1;
          const newRow = {
            id: newId,
            recipient_user_id: recId,
            complaint_id: cmpId,
            commitment_id: cmtId,
            notification_type: nType,
            title,
            message: msg,
            is_read: 0,
            created_at: new Date().toISOString(),
            read_at: null
          };
          notifs.push(newRow);
          return [{ insertId: newId, affectedRows: 1 }];
        }
        if (sql.includes('SELECT COUNT(*) AS unread_count FROM notifications')) {
          const recId = params[0];
          const count = notifs.filter((n) => n.recipient_user_id === recId && !n.is_read).length;
          return [[{ unread_count: count }]];
        }
        if (sql.includes('SELECT COUNT(*) AS total FROM notifications')) {
          const recId = params[0];
          let matched = notifs.filter((n) => n.recipient_user_id === recId);
          if (sql.includes('is_read = FALSE')) {
            matched = matched.filter((n) => !n.is_read);
          }
          return [[{ total: matched.length }]];
        }
        if (sql.includes('SELECT') && sql.includes('FROM notifications n')) {
          const recId = params[0];
          let matched = notifs.filter((n) => n.recipient_user_id === recId);
          if (sql.includes('is_read = FALSE')) {
            matched = matched.filter((n) => !n.is_read);
          }
          return [matched];
        }
        if (sql.includes('FROM notifications WHERE id = ?')) {
          const nId = params[0];
          const matched = notifs.filter((n) => n.id === nId);
          return [matched];
        }
        if (sql.includes('UPDATE notifications SET is_read = TRUE')) {
          if (sql.includes('WHERE id = ? AND recipient_user_id = ?')) {
            const [nId, uId] = params;
            const target = notifs.find((n) => n.id === nId && n.recipient_user_id === uId);
            if (target && !target.is_read) {
              target.is_read = 1;
              target.read_at = new Date().toISOString();
              return [{ affectedRows: 1 }];
            }
            return [{ affectedRows: 0 }];
          }
          if (sql.includes('WHERE recipient_user_id = ? AND is_read = FALSE')) {
            const uId = params[0];
            let count = 0;
            notifs.forEach((n) => {
              if (n.recipient_user_id === uId && !n.is_read) {
                n.is_read = 1;
                n.read_at = new Date().toISOString();
                count++;
              }
            });
            return [{ affectedRows: count }];
          }
        }
        return [[]];
      }
    };

    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql, params) => mockConn.query(sql, params)
    };

    return {
      mockPool,
      mockConn,
      executedQueries,
      getNotifications: () => notifs,
      getTxState: () => ({ txBegun, txCommitted, txRolledBack, connReleased })
    };
  }

  // 1. Notification Creation
  test('1. Notification creation with valid data succeeds and manages standalone transaction', async () => {
    const { mockPool, getTxState } = createMockDb();

    const notif = await NotificationService.createNotification(
      {
        recipient_user_id: 10,
        complaint_id: 101,
        commitment_id: 201,
        notification_type: 'complaint_assigned',
        title: 'New Complaint Assigned',
        message: 'Complaint CMP-2026-0001 has been assigned to you.'
      },
      null,
      mockPool
    );

    assert.equal(notif.recipient_user_id, 10);
    assert.equal(notif.complaint_id, 101);
    assert.equal(notif.title, 'New Complaint Assigned');
    assert.equal(notif.is_read, false);

    const tx = getTxState();
    assert.equal(tx.txBegun, true);
    assert.equal(tx.txCommitted, true);
    assert.equal(tx.connReleased, true);
  });

  test('2. Notification creation using caller-provided transaction connection preserves caller ownership', async () => {
    const { mockConn, getTxState } = createMockDb();

    let externalCommitted = false;
    let externalRolledBack = false;
    let externalReleased = false;

    const callerConnection = {
      ...mockConn,
      commit: async () => { externalCommitted = true; },
      rollback: async () => { externalRolledBack = true; },
      release: () => { externalReleased = true; }
    };

    const notif = await NotificationService.createNotification(
      {
        recipient_user_id: 20,
        complaint_id: 101,
        notification_type: 'resolution_submitted',
        title: 'Resolution Submitted',
        message: 'A resolution proof has been submitted for your review.'
      },
      callerConnection
    );

    assert.equal(notif.recipient_user_id, 20);

    // Verify NotificationService did NOT commit, rollback, or release the caller connection
    assert.equal(externalCommitted, false, 'Service must not commit caller-owned connection');
    assert.equal(externalRolledBack, false, 'Service must not rollback caller-owned connection');
    assert.equal(externalReleased, false, 'Service must not release caller-owned connection');

    // Caller can commit when ready
    await callerConnection.commit();
    assert.equal(externalCommitted, true);
  });

  test('3. Invalid recipient and related record handling throws ApiError', async () => {
    const { mockPool } = createMockDb();

    // Non-existent recipient
    await assert.rejects(
      async () =>
        NotificationService.createNotification(
          {
            recipient_user_id: 9999,
            notification_type: 'test_alert',
            title: 'Test',
            message: 'Test message'
          },
          null,
          mockPool
        ),
      (err) => err.status === 400 && err.message.includes('Recipient user does not exist')
    );

    // Non-existent complaint
    await assert.rejects(
      async () =>
        NotificationService.createNotification(
          {
            recipient_user_id: 10,
            complaint_id: 9999,
            notification_type: 'test_alert',
            title: 'Test',
            message: 'Test message'
          },
          null,
          mockPool
        ),
      (err) => err.status === 400 && err.message.includes('Referenced complaint does not exist')
    );

    // Non-existent commitment
    await assert.rejects(
      async () =>
        NotificationService.createNotification(
          {
            recipient_user_id: 10,
            commitment_id: 9999,
            notification_type: 'test_alert',
            title: 'Test',
            message: 'Test message'
          },
          null,
          mockPool
        ),
      (err) => err.status === 400 && err.message.includes('Referenced commitment does not exist')
    );
  });

  // 2. Listing & Isolation
  test('4. Listing returns only the authenticated user notifications', async () => {
    const existingNotifs = [
      { id: 1, recipient_user_id: 10, notification_type: 'test', title: 'For Alice 1', message: 'M1', is_read: 0, created_at: '2026-11-20T10:00:00Z' },
      { id: 2, recipient_user_id: 20, notification_type: 'test', title: 'For Bob', message: 'M2', is_read: 0, created_at: '2026-11-20T11:00:00Z' },
      { id: 3, recipient_user_id: 10, notification_type: 'test', title: 'For Alice 2', message: 'M3', is_read: 1, created_at: '2026-11-20T12:00:00Z' }
    ];

    const { mockPool } = createMockDb({ notifications: existingNotifs });

    const aliceResult = await NotificationService.getUserNotifications(10, { page: 1, limit: 10 }, mockPool);
    assert.equal(aliceResult.notifications.length, 2);
    assert.ok(aliceResult.notifications.every((n) => n.recipient_user_id === 10));

    const bobResult = await NotificationService.getUserNotifications(20, { page: 1, limit: 10 }, mockPool);
    assert.equal(bobResult.notifications.length, 1);
    assert.equal(bobResult.notifications[0].title, 'For Bob');
  });

  test('5. Unread-only filtering and unread count', async () => {
    const existingNotifs = [
      { id: 1, recipient_user_id: 10, notification_type: 'test', title: 'N1', message: 'M1', is_read: 0, created_at: '2026-11-20T10:00:00Z' },
      { id: 2, recipient_user_id: 10, notification_type: 'test', title: 'N2', message: 'M2', is_read: 1, created_at: '2026-11-20T11:00:00Z' },
      { id: 3, recipient_user_id: 10, notification_type: 'test', title: 'N3', message: 'M3', is_read: 0, created_at: '2026-11-20T12:00:00Z' }
    ];

    const { mockPool } = createMockDb({ notifications: existingNotifs });

    const unreadCount = await NotificationService.getUnreadCount(10, mockPool);
    assert.equal(unreadCount.unread_count, 2);

    const unreadList = await NotificationService.getUserNotifications(10, { unread_only: true }, mockPool);
    assert.equal(unreadList.notifications.length, 2);
    assert.ok(unreadList.notifications.every((n) => n.is_read === false));
  });

  // 3. Mark as Read & Idempotency
  test('6. Mark-one-read success and idempotency', async () => {
    const existingNotifs = [
      { id: 1, recipient_user_id: 10, notification_type: 'test', title: 'N1', message: 'M1', is_read: 0, created_at: '2026-11-20T10:00:00Z', read_at: null }
    ];

    const { mockPool } = createMockDb({ notifications: existingNotifs });

    // First call marks it read
    const res1 = await NotificationService.markAsRead(1, 10, mockPool);
    assert.equal(res1.is_read, true);

    // Second call is safely idempotent
    const res2 = await NotificationService.markAsRead(1, 10, mockPool);
    assert.equal(res2.is_read, true);
  });

  test('7. Cross-user mark read attempts are rejected with 404', async () => {
    const existingNotifs = [
      { id: 1, recipient_user_id: 10, notification_type: 'test', title: 'N1', message: 'M1', is_read: 0, created_at: '2026-11-20T10:00:00Z' }
    ];

    const { mockPool } = createMockDb({ notifications: existingNotifs });

    // User 20 attempts to mark user 10's notification as read
    await assert.rejects(
      async () => NotificationService.markAsRead(1, 20, mockPool),
      (err) => err.status === 404 && err.message.includes('Notification not found')
    );
  });

  test('8. Mark-all-read updates only target user unread notifications', async () => {
    const existingNotifs = [
      { id: 1, recipient_user_id: 10, notification_type: 'test', title: 'N1', message: 'M1', is_read: 0, created_at: '2026-11-20T10:00:00Z' },
      { id: 2, recipient_user_id: 10, notification_type: 'test', title: 'N2', message: 'M2', is_read: 0, created_at: '2026-11-20T11:00:00Z' },
      { id: 3, recipient_user_id: 20, notification_type: 'test', title: 'N3', message: 'M3', is_read: 0, created_at: '2026-11-20T12:00:00Z' }
    ];

    const { mockPool, getNotifications } = createMockDb({ notifications: existingNotifs });

    const result = await NotificationService.markAllAsRead(10, mockPool);
    assert.equal(result.updated_count, 2);

    const notifs = getNotifications();
    const bobNotif = notifs.find((n) => n.recipient_user_id === 20);
    assert.equal(bobNotif.is_read, 0, 'User 20 notification must remain unread');
  });
});
