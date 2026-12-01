import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';

describe('Tasks 15.1 & 15.2 — Deadline Extension Request & Review Integration Tests', () => {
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
    setTokenProvider(() => 'mock-extension-jwt-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  // =========================================================================
  // PART 1: Task 15.1 — Staff Deadline Extension Requests
  // =========================================================================
  describe('Task 15.1 — Staff Deadline Extension Requests', () => {
    test('submits valid deadline extension request via POST /api/commitments/:id/extensions', async () => {
      const commitmentId = 42;
      const futureDeadline = new Date(Date.now() + 86400000 * 5).toISOString();
      const reason = 'Waiting for procurement of replacement network cards from manufacturer.';

      mockFetch((url, options) => {
        assert.match(url, new RegExp(`/api/commitments/${commitmentId}/extensions$`));
        assert.equal(options.method, 'POST');

        const authHeader = options.headers instanceof Headers
          ? options.headers.get('Authorization')
          : (options.headers?.Authorization || options.headers?.authorization);
        assert.equal(authHeader, 'Bearer mock-extension-jwt-token');

        const body = JSON.parse(options.body);
        assert.equal(body.requested_deadline, futureDeadline);
        assert.equal(body.reason, reason);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Deadline extension requested successfully.',
            data: {
              extension: {
                id: 101,
                commitment_id: commitmentId,
                requested_by: 12,
                previous_deadline: new Date(Date.now() + 86400000 * 2).toISOString(),
                requested_deadline: futureDeadline,
                reason,
                approval_status: 'pending',
                approval_remarks: null,
                requested_at: new Date().toISOString()
              }
            }
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.post(`/commitments/${commitmentId}/extensions`, {
        requested_deadline: futureDeadline,
        reason
      });

      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.extension.id, 101);
      assert.equal(response.data.extension.approval_status, 'pending');
      assert.equal(response.data.extension.reason, reason);
    });

    test('handles 409 Conflict when a pending extension request already exists', async () => {
      const commitmentId = 42;
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'A pending deadline extension request already exists for this commitment.',
            status: 409
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post(`/commitments/${commitmentId}/extensions`, {
            requested_deadline: new Date(Date.now() + 86400000 * 7).toISOString(),
            reason: 'Additional delay due to hardware backorder.'
          });
        },
        (err) => {
          assert.equal(err.status, 409);
          assert.match(err.message, /already exists/i);
          return true;
        }
      );
    });

    test('retrieves extension history via GET /api/commitments/:id/extensions', async () => {
      const commitmentId = 42;
      mockFetch((url, options) => {
        assert.match(url, new RegExp(`/api/commitments/${commitmentId}/extensions$`));
        assert.equal(options.method, 'GET');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Extension history retrieved successfully.',
            data: {
              extensions: [
                {
                  id: 101,
                  commitment_id: commitmentId,
                  previous_deadline: '2026-11-28T10:00:00.000Z',
                  requested_deadline: '2026-12-05T10:00:00.000Z',
                  reason: 'Parts delay from vendor shipment',
                  approval_status: 'pending',
                  approval_remarks: null
                },
                {
                  id: 95,
                  commitment_id: commitmentId,
                  previous_deadline: '2026-11-20T10:00:00.000Z',
                  requested_deadline: '2026-11-28T10:00:00.000Z',
                  reason: 'Initial diagnostic revealed deeper controller failure',
                  approval_status: 'approved',
                  approval_remarks: 'Approved per lab coordinator request'
                }
              ]
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get(`/commitments/${commitmentId}/extensions`);
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.extensions.length, 2);
      assert.equal(response.data.extensions[0].approval_status, 'pending');
      assert.equal(response.data.extensions[1].approval_status, 'approved');
    });

    test('handles 403 Forbidden when unauthorized user requests extension', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Access denied. Only Staff members can submit deadline extension requests.',
            status: 403
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/commitments/42/extensions', {
            requested_deadline: new Date(Date.now() + 86400000 * 3).toISOString(),
            reason: 'Testing unauthorized submission.'
          });
        },
        (err) => {
          assert.equal(err.status, 403);
          assert.match(err.message, /Access denied/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // PART 2: Task 15.2 — HOD & Admin Deadline Extension Review
  // =========================================================================
  describe('Task 15.2 — HOD & Admin Deadline Extension Review', () => {
    test('fetches review queue via GET /api/extensions with pending filter', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/extensions\?.*status=pending/);
        assert.equal(options.method, 'GET');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Extension review queue retrieved successfully.',
            data: [
              {
                id: 101,
                commitment_id: 42,
                complaint_id: 19,
                complaint_code: 'CLR-0019',
                complaint_title: 'Server Rack Overheating in Server Room',
                responsible_user_id: 12,
                responsible_user_name: 'Dr. Suresh Kumar',
                responsible_department_id: 1,
                responsible_department_name: 'Computer Science',
                previous_deadline: '2026-11-28T10:00:00.000Z',
                requested_deadline: '2026-12-05T10:00:00.000Z',
                reason: 'Waiting for procurement of replacement cooling fans.',
                approval_status: 'pending',
                approval_remarks: null
              }
            ],
            pagination: {
              total: 1,
              page: 1,
              limit: 20,
              totalPages: 1
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/extensions?status=pending');
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.length, 1);
      assert.equal(response.data[0].complaint_code, 'CLR-0019');
      assert.equal(response.data[0].approval_status, 'pending');
    });

    test('approves extension request via POST /api/extensions/:id/approve with optional remarks', async () => {
      const extensionId = 101;
      const remarks = 'Extension approved. Please expedite delivery of parts.';

      mockFetch((url, options) => {
        assert.match(url, new RegExp(`/api/extensions/${extensionId}/approve$`));
        assert.equal(options.method, 'POST');

        const body = JSON.parse(options.body);
        assert.equal(body.remarks, remarks);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Deadline extension approved successfully.',
            data: {
              extension: {
                id: extensionId,
                commitment_id: 42,
                approval_status: 'approved',
                approval_remarks: remarks,
                approved_by: 5,
                reviewed_at: new Date().toISOString()
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.post(`/extensions/${extensionId}/approve`, { remarks });
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.extension.approval_status, 'approved');
      assert.equal(response.data.extension.approval_remarks, remarks);
    });

    test('rejects extension request via POST /api/extensions/:id/reject with mandatory remarks', async () => {
      const extensionId = 101;
      const remarks = 'Critical infrastructure; please utilize backup cooler immediately.';

      mockFetch((url, options) => {
        assert.match(url, new RegExp(`/api/extensions/${extensionId}/reject$`));
        assert.equal(options.method, 'POST');

        const body = JSON.parse(options.body);
        assert.equal(body.remarks, remarks);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Deadline extension rejected successfully.',
            data: {
              extension: {
                id: extensionId,
                commitment_id: 42,
                approval_status: 'rejected',
                approval_remarks: remarks,
                approved_by: 5,
                reviewed_at: new Date().toISOString()
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.post(`/extensions/${extensionId}/reject`, { remarks });
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.extension.approval_status, 'rejected');
      assert.equal(response.data.extension.approval_remarks, remarks);
    });

    test('handles 409 Conflict when attempting to review an already-reviewed extension', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Extension request has already been reviewed and is not in pending status.',
            status: 409
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/extensions/101/approve', { remarks: 'Duplicate approval attempt.' });
        },
        (err) => {
          assert.equal(err.status, 409);
          assert.match(err.message, /already been reviewed/i);
          return true;
        }
      );
    });

    test('handles 403 Forbidden when HOD attempts review outside their department', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Access denied. You can only review extension requests for your department.',
            status: 403
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/extensions/202/approve', {});
        },
        (err) => {
          assert.equal(err.status, 403);
          assert.match(err.message, /department/i);
          return true;
        }
      );
    });
  });
});
