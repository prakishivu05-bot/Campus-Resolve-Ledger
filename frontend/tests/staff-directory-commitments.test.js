import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';

describe('Tasks 14.1 & 14.2 — Staff Directory & Commitment Management Unit Tests', () => {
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
    setTokenProvider(() => 'mock-test-jwt-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  // =========================================================================
  // 1. Task 14.1 — Staff Directory Retrieval & Authorization
  // =========================================================================
  describe('1. Task 14.1 — Staff Directory Retrieval & Boundary Enforcement', () => {
    test('fetches active staff directory from GET /api/staff', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/staff$/);
        const authHeader = options.headers instanceof Headers
          ? options.headers.get('Authorization')
          : (options.headers?.Authorization || options.headers?.authorization);
        assert.equal(authHeader, 'Bearer mock-test-jwt-token');

        return new Response(
          JSON.stringify({
            status: 'success',
            message: 'Staff directory retrieved successfully.',
            data: {
              staff: [
                {
                  id: 15,
                  full_name: 'Dr. Suresh Kumar',
                  email: 'suresh@college.edu',
                  department_id: 1,
                  department_name: 'Computer Science',
                  is_active: true
                },
                {
                  id: 16,
                  full_name: 'Prof. Ananya Rao',
                  email: 'ananya@college.edu',
                  department_id: 1,
                  department_name: 'Computer Science',
                  is_active: true
                }
              ]
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/staff');
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.status, 'success');
      assert.equal(response.data.staff.length, 2);
      assert.equal(response.data.staff[0].id, 15);
      assert.equal(response.data.staff[0].full_name, 'Dr. Suresh Kumar');
    });

    test('handles 403 Forbidden when unprivileged role requests staff directory', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Access denied. Staff directory is restricted to Administrators and Department Heads.'
          }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.get('/staff');
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 403);
          assert.match(err.message, /restricted/i);
          return true;
        }
      );
    });

    test('filters available staff dynamically by complaint department', () => {
      const allStaff = [
        { id: 10, name: 'Prof. Anil', department_id: 1, department: 'CSE' },
        { id: 20, name: 'Prof. Priya', department_id: 2, department: 'ECE' },
        { id: 30, name: 'Prof. Meera', department_id: 1, department: 'CSE' }
      ];

      const cseComplaint = { id: 'CLR-0001', department_id: 1, department: 'CSE' };
      const eceComplaint = { id: 'CLR-0002', department_id: 2, department: 'ECE' };

      const cseAvailable = allStaff.filter(
        (s) => Number(s.department_id) === Number(cseComplaint.department_id)
      );
      assert.equal(cseAvailable.length, 2);
      assert.deepEqual(cseAvailable.map((s) => s.id), [10, 30]);

      const eceAvailable = allStaff.filter(
        (s) => Number(s.department_id) === Number(eceComplaint.department_id)
      );
      assert.equal(eceAvailable.length, 1);
      assert.equal(eceAvailable[0].id, 20);
    });
  });

  // =========================================================================
  // 2. Task 14.2 — Commitment Creation, Retrieval & Status Update
  // =========================================================================
  describe('2. Task 14.2 — Commitment Management APIs', () => {
    test('creates formal commitment via POST /api/complaints/:id/commitments', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/complaints\/42\/commitments$/);
        assert.equal(options.method, 'POST');

        const body = JSON.parse(options.body);
        assert.equal(body.action_statement, 'Replace network switch port 12');
        assert.equal(body.expected_outcome, 'Connectivity restored to lab computers');
        assert.ok(body.deadline);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Commitment created successfully.',
            data: {
              commitment: {
                id: 101,
                complaint_id: 42,
                responsible_user_id: 15,
                required_action: body.action_statement,
                expected_outcome: body.expected_outcome,
                original_deadline: body.deadline,
                current_deadline: body.deadline,
                status: 'active'
              }
            }
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.post('/complaints/42/commitments', {
        action_statement: 'Replace network switch port 12',
        expected_outcome: 'Connectivity restored to lab computers',
        deadline: '2026-11-30T10:00:00.000Z'
      });

      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.success, true);
      assert.equal(response.data.commitment.id, 101);
      assert.equal(response.data.commitment.status, 'active');
      assert.equal(response.data.commitment.original_deadline, response.data.commitment.current_deadline);
    });

    test('retrieves commitments for assigned complaint via GET /api/complaints/:id/commitments', async () => {
      mockFetch((url) => {
        assert.match(url, /\/api\/complaints\/42\/commitments$/);
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Commitments retrieved successfully.',
            data: [
              {
                id: 101,
                complaint_id: 42,
                required_action: 'Replace network switch',
                expected_outcome: 'Lab operational',
                original_deadline: '2026-11-30T10:00:00.000Z',
                current_deadline: '2026-11-30T10:00:00.000Z',
                status: 'active',
                responsible_user_name: 'Dr. Suresh Kumar'
              }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/complaints/42/commitments');
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.data.length, 1);
      assert.equal(response.data[0].id, 101);
      assert.equal(response.data[0].responsible_user_name, 'Dr. Suresh Kumar');
    });

    test('updates commitment status to fulfilled via PATCH /api/commitments/:id/status', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/commitments\/101\/status$/);
        assert.equal(options.method, 'PATCH');
        const body = JSON.parse(options.body);
        assert.equal(body.status, 'fulfilled');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Commitment status updated successfully.',
            data: {
              id: 101,
              status: 'fulfilled',
              fulfilled_at: '2026-11-27T18:00:00.000Z'
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.patch('/commitments/101/status', { status: 'fulfilled' });
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.data.status, 'fulfilled');
    });

    test('rejects commitment update when transition is invalid (400 Bad Request)', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            success: false,
            message: "Invalid commitment status transition from 'fulfilled' to 'cancelled'."
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.patch('/commitments/101/status', { status: 'cancelled' });
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.match(err.message, /Invalid commitment status transition/);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 3. Task 14.2 — Accurate Dashboard Metrics Calculation & De-duplication
  // =========================================================================
  describe('3. Task 14.2 — Commitment Metrics Calculation & De-duplication', () => {
    const now = new Date('2026-11-27T12:00:00.000Z').getTime();

    const sampleCommitments = [
      {
        id: 1,
        complaint_id: 10,
        status: 'active',
        current_deadline: '2026-12-05T10:00:00.000Z' // Future -> active
      },
      {
        id: 2,
        complaint_id: 10,
        status: 'fulfilled',
        current_deadline: '2026-11-20T10:00:00.000Z'
      },
      {
        id: 3,
        complaint_id: 20,
        status: 'active',
        current_deadline: '2026-11-25T10:00:00.000Z' // Passed deadline -> overdue
      },
      {
        id: 4,
        complaint_id: 30,
        status: 'overdue',
        current_deadline: '2026-11-24T10:00:00.000Z' // Explicitly overdue
      },
      {
        id: 5,
        complaint_id: 30,
        status: 'cancelled',
        current_deadline: '2026-11-29T10:00:00.000Z'
      }
    ];

    test('accurately calculates active, fulfilled, and overdue commitments', () => {
      const activeCount = sampleCommitments.filter(
        (c) => c.status === 'active' && new Date(c.current_deadline).getTime() >= now
      ).length;

      const fulfilledCount = sampleCommitments.filter(
        (c) => c.status === 'fulfilled'
      ).length;

      const overdueCount = sampleCommitments.filter(
        (c) => c.status === 'overdue' || (c.status === 'active' && new Date(c.current_deadline).getTime() < now)
      ).length;

      const totalCount = sampleCommitments.length;

      assert.equal(activeCount, 1); // id: 1
      assert.equal(fulfilledCount, 1); // id: 2
      assert.equal(overdueCount, 2); // id: 3 (active but deadline passed) & id: 4 (overdue)
      assert.equal(totalCount, 5);
    });

    test('de-duplicates commitments when multiple complaints share records', () => {
      // Simulate multiple complaints or assignments returning overlapping records
      const duplicateList = [
        ...sampleCommitments,
        sampleCommitments[0], // Duplicate id: 1
        sampleCommitments[1]  // Duplicate id: 2
      ];

      assert.equal(duplicateList.length, 7);

      const uniqueMap = new Map();
      duplicateList.forEach((comm) => {
        if (comm && comm.id) {
          uniqueMap.set(comm.id, comm);
        }
      });
      const uniqueCommitments = Array.from(uniqueMap.values());

      assert.equal(uniqueCommitments.length, 5);
      assert.deepEqual(uniqueCommitments.map((c) => c.id).sort(), [1, 2, 3, 4, 5]);
    });
  });
});
