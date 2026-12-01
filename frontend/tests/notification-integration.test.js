import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';
import { normalizeNotification } from '../src/utils/notification-normalizer.js';

describe('Tasks 17.1 & 17.2 — Real Notification Centre & Event Coverage Integration Tests', () => {
  const originalFetch = globalThis.fetch;
  let mockFetchCalls = [];

  function mockFetch(handler) {
    globalThis.fetch = async (url, options = {}) => {
      mockFetchCalls.push({ url, options });
      return handler(url, options);
    };
  }

  beforeEach(() => {
    mockFetchCalls = [];
    setTokenProvider(() => 'test-jwt-token-12345');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  // =========================================================================
  // 1. Notification Normalizer Tests
  // =========================================================================
  describe('1. Notification Normalizer — Schema & Event Translation', () => {
    test('normalizes raw complaint_submitted notification correctly', () => {
      const raw = {
        id: 101,
        recipient_user_id: 15,
        notification_type: 'complaint_submitted',
        title: 'Complaint Submitted Successfully',
        message: 'Your complaint CMP-2026-0089 has been submitted.',
        entity_type: 'complaint',
        entity_id: 89,
        is_read: 0,
        read_at: null,
        created_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
        payload: {
          complaint_id: 89,
          complaint_tracking_number: 'CMP-2026-0089',
          priority: 'High',
        },
      };

      const normalized = normalizeNotification(raw);

      assert.equal(normalized.id, 101);
      assert.equal(normalized.title, 'Complaint Submitted Successfully');
      assert.equal(normalized.category, 'Complaints');
      assert.equal(normalized.priority, 'High');
      assert.equal(normalized.tone, 'purple');
      assert.equal(normalized.read, false);
      assert.equal(normalized.is_read, false);
      assert.equal(normalized.complaintId, 'CMP-2026-0089');
      assert.ok(normalized.time && normalized.time.length > 0);
    });

    test('normalizes resolution_submitted notification with green tone and correct category', () => {
      const raw = {
        id: 102,
        recipient_user_id: 20,
        notification_type: 'resolution_submitted',
        title: 'Resolution Submitted for Review',
        message: 'A resolution has been submitted for CMP-2026-0055.',
        entity_type: 'resolution',
        entity_id: 30,
        is_read: 1,
        read_at: '2026-11-27T10:00:00Z',
        created_at: '2026-11-27T09:30:00Z',
        payload: {
          complaint_id: 55,
        },
      };

      const normalized = normalizeNotification(raw);

      assert.equal(normalized.id, 102);
      assert.equal(normalized.category, 'Resolutions');
      assert.equal(normalized.tone, 'green');
      assert.equal(normalized.read, true);
      assert.equal(normalized.is_read, true);
      assert.equal(normalized.complaintId, 'CLR-0055');
    });

    test('normalizes extension_requested notification with orange tone and High priority', () => {
      const raw = {
        id: 103,
        recipient_user_id: 25,
        notification_type: 'extension_requested',
        title: 'Deadline Extension Requested',
        message: 'Faculty requested a deadline extension for CMP-2026-0012.',
        is_read: 0,
        created_at: new Date().toISOString(),
      };

      const normalized = normalizeNotification(raw);

      assert.equal(normalized.id, 103);
      assert.equal(normalized.category, 'Extensions');
      assert.equal(normalized.tone, 'orange');
      assert.equal(normalized.priority, 'High');
      assert.equal(normalized.read, false);
    });

    test('handles null, undefined and edge case payload inputs gracefully', () => {
      assert.equal(normalizeNotification(null), null);
      assert.equal(normalizeNotification(undefined), null);

      const minimal = normalizeNotification({ id: 999 });
      assert.equal(minimal.id, 999);
      assert.equal(minimal.title, 'Notification');
      assert.equal(minimal.category, 'System Alerts');
      assert.equal(minimal.priority, 'Medium');
      assert.equal(minimal.tone, 'teal');
      assert.equal(minimal.read, false);
    });
  });

  // =========================================================================
  // 2. Notification API Client Contract Conformance
  // =========================================================================
  describe('2. Notification API Client — Endpoints & Data Transport', () => {
    test('fetches paginated notifications via GET /api/notifications', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/notifications\?page=1&limit=10$/);
        assert.equal(options.method, 'GET');
        assert.equal(options.headers.get('Authorization'), 'Bearer test-jwt-token-12345');

        return new Response(
          JSON.stringify({
            success: true,
            data: {
              notifications: [
                { id: 1, notification_type: 'complaint_submitted', title: 'Submitted', is_read: 0 },
                { id: 2, notification_type: 'complaint_assigned', title: 'Assigned', is_read: 1 },
              ],
              pagination: {
                total: 2,
                page: 1,
                limit: 10,
                totalPages: 1,
                hasNextPage: false,
                hasPrevPage: false,
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/notifications?page=1&limit=10');
      assert.equal(response.success, true);
      assert.equal(response.data.notifications.length, 2);
      assert.equal(response.data.pagination.total, 2);
    });

    test('fetches unread notification count via GET /api/notifications/unread-count', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/notifications\/unread-count$/);
        assert.equal(options.method, 'GET');

        return new Response(
          JSON.stringify({
            success: true,
            data: {
              unread_count: 5,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/notifications/unread-count');
      assert.equal(response.success, true);
      assert.equal(response.data.unread_count, 5);
    });

    test('marks single notification as read via PATCH /api/notifications/:id/read', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/notifications\/42\/read$/);
        assert.equal(options.method, 'PATCH');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Notification marked as read.',
            data: {
              notification: {
                id: 42,
                is_read: 1,
                read_at: '2026-11-27T21:00:00Z',
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.patch('/notifications/42/read');
      assert.equal(response.success, true);
      assert.equal(response.data.notification.id, 42);
      assert.equal(response.data.notification.is_read, 1);
    });

    test('marks all notifications as read via PATCH /api/notifications/mark-all-read', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/notifications\/mark-all-read$/);
        assert.equal(options.method, 'PATCH');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'All notifications marked as read.',
            data: {
              updated_count: 7,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.patch('/notifications/mark-all-read');
      assert.equal(response.success, true);
      assert.equal(response.data.updated_count, 7);
    });
  });

  // =========================================================================
  // 3. Security & Recipient Isolation
  // =========================================================================
  describe('3. Recipient Isolation & Error Handling', () => {
    test('throws ApiError with 404 when attempting to mark another user notification as read', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Notification not found or access denied.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.patch('/notifications/9999/read');
        },
        (error) => {
          assert.ok(error instanceof ApiError);
          assert.equal(error.status, 404);
          assert.match(error.message, /Notification not found or access denied/);
          return true;
        }
      );
    });
  });
});
