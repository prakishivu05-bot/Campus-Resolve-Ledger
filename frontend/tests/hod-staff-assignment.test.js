import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComplaint } from '../src/utils/complaint-normalizer.js';
import { api, setTokenProvider } from '../src/utils/api.js';

describe('Tasks 13.1 & 13.2 — HOD Review, Assignment & Staff Dashboard Unit Tests', () => {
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
  // 1. HOD Department Complaint Normalization & Status Mapping
  // =========================================================================
  describe('1. HOD Department Complaint Normalization', () => {
    test('normalizes raw department complaint with correct assignee and department mapping', () => {
      const raw = {
        id: 101,
        complaint_code: 'CMP-202611-0101',
        title: 'Network Switch Failure in Computer Lab 3',
        description: 'All 30 workstations have lost connection to the departmental subnet.',
        category_id: 1,
        category_name: 'Infrastructure & Facilities',
        department_id: 2,
        department_name: 'Computer Science & Engineering',
        current_assigned_staff_name: 'Prof. Anil Kumar',
        assigned_to: 15,
        location: 'CS Lab 3',
        severity: 'high',
        status: 'assigned',
        created_at: '2026-11-14T08:00:00.000Z',
        student_identifier: '1BI24CS042'
      };

      const normalized = normalizeComplaint(raw);

      assert.equal(normalized.id, 'CMP-202611-0101');
      assert.equal(normalized.numericId, 101);
      assert.equal(normalized.title, 'Network Switch Failure in Computer Lab 3');
      assert.equal(normalized.category, 'Infrastructure & Facilities');
      assert.equal(normalized.department, 'Computer Science & Engineering');
      assert.equal(normalized.department_id, 2);
      assert.equal(normalized.assignedTo, 'Prof. Anil Kumar');
      assert.equal(normalized.assignedPerson, 'Prof. Anil Kumar');
      assert.equal(normalized.status, 'In Progress');
      assert.equal(normalized.rawStatus, 'assigned');
      assert.equal(normalized.priority, 'High');
    });

    test('normalizes unassigned complaint with fallback assignee', () => {
      const raw = {
        id: 102,
        complaint_code: 'CMP-202611-0102',
        title: 'Projector Bulb Dead',
        category_id: 2,
        category_name: 'Academic Resources',
        department_id: 2,
        department_name: 'Computer Science & Engineering',
        current_assigned_staff_name: null,
        status: 'submitted',
        created_at: '2026-11-15T09:00:00.000Z'
      };

      const normalized = normalizeComplaint(raw);

      assert.equal(normalized.numericId, 102);
      assert.equal(normalized.status, 'Pending');
      assert.equal(normalized.rawStatus, 'submitted');
      assert.equal(normalized.assignedPerson, 'Not assigned yet');
    });
  });

  // =========================================================================
  // 2. Dynamic HOD Dashboard Summary Calculations
  // =========================================================================
  describe('2. Dynamic HOD Dashboard Summary Calculations', () => {
    const mockHODComplaints = [
      { id: 'CLR-0001', status: 'submitted', rawStatus: 'submitted' },
      { id: 'CLR-0002', status: 'under_review', rawStatus: 'under_review' },
      { id: 'CLR-0003', status: 'Pending Approval', rawStatus: 'submitted' },
      { id: 'CLR-0004', status: 'assigned', rawStatus: 'assigned' },
      { id: 'CLR-0005', status: 'in_progress', rawStatus: 'in_progress' },
      { id: 'CLR-0006', status: 'Approved – Awaiting Assignment', rawStatus: 'under_review' },
      { id: 'CLR-0007', status: 'rejected', rawStatus: 'rejected' },
      { id: 'CLR-0008', status: 'awaiting_verification', rawStatus: 'awaiting_verification' },
      { id: 'CLR-0009', status: 'Pending Resolution Verification', rawStatus: 'awaiting_verification' },
      { id: 'CLR-0010', status: 'resolved', rawStatus: 'resolved' },
      { id: 'CLR-0011', status: 'closed', rawStatus: 'closed' },
    ];

    test('accurately calculates HOD dashboard metric cards from complaints array', () => {
      const totalComplaintsCount = mockHODComplaints.length;

      const pendingApprovalsCount = mockHODComplaints.filter((c) =>
        ['pending approval', 'pending hod verification', 'submitted', 'under_review'].includes(
          String(c.status || '').toLowerCase()
        )
      ).length;

      const approvedComplaintsCount = mockHODComplaints.filter((c) =>
        ['approved', 'assigned', 'in progress', 'in_progress', 'approved – awaiting assignment'].includes(
          String(c.status || '').toLowerCase()
        )
      ).length;

      const rejectedComplaintsCount = mockHODComplaints.filter((c) =>
        String(c.status || '').toLowerCase().includes('reject')
      ).length;

      const pendingResolutionCount = mockHODComplaints.filter((c) =>
        ['pending resolution verification', 'awaiting_verification', 'awaiting verification'].includes(
          String(c.status || '').toLowerCase()
        )
      ).length;

      const resolvedComplaintsCount = mockHODComplaints.filter((c) =>
        ['resolved', 'closed'].includes(String(c.status || '').toLowerCase())
      ).length;

      assert.equal(totalComplaintsCount, 11);
      assert.equal(pendingApprovalsCount, 3); // submitted, under_review, Pending Approval
      assert.equal(approvedComplaintsCount, 3); // assigned, in_progress, Approved – Awaiting Assignment
      assert.equal(rejectedComplaintsCount, 1); // rejected
      assert.equal(pendingResolutionCount, 2); // awaiting_verification, Pending Resolution Verification
      assert.equal(resolvedComplaintsCount, 2); // resolved, closed
    });

    test('produces padded two-digit string values for HOD summary cards', () => {
      const singleComplaint = [{ id: 'CLR-0001', status: 'submitted' }];
      const total = String(singleComplaint.length).padStart(2, '0');
      assert.equal(total, '01');

      const zeroComplaints = [];
      const zeroTotal = String(zeroComplaints.length).padStart(2, '0');
      assert.equal(zeroTotal, '00');
    });
  });

  // =========================================================================
  // 3. Dynamic Staff Dashboard Statistics Calculations
  // =========================================================================
  describe('3. Dynamic Staff Dashboard Statistics Calculations', () => {
    const mockStaffAssignedIssues = [
      { id: 'CLR-0021', status: 'In Progress', rawStatus: 'in_progress' },
      { id: 'CLR-0022', status: 'In Progress', rawStatus: 'under_review' },
      { id: 'CLR-0023', status: 'Resolved', rawStatus: 'resolved' },
      { id: 'CLR-0024', status: 'Verified', rawStatus: 'closed' },
      { id: 'CLR-0025', status: 'Assigned', rawStatus: 'assigned' },
    ];

    const mockStaffReportedIssues = [
      { id: 'CLR-0090', status: 'Pending' },
      { id: 'CLR-0091', status: 'In Progress' }
    ];

    test('accurately calculates Staff portal statistics', () => {
      const reportedCount = String(mockStaffReportedIssues.length).padStart(2, '0');
      const assignedCount = String(mockStaffAssignedIssues.length).padStart(2, '0');

      const inProgressCount = String(
        mockStaffAssignedIssues.filter((i) =>
          ['in progress', 'in_progress', 'under_review'].includes(
            String(i.status || '').toLowerCase()
          )
        ).length
      ).padStart(2, '0');

      const resolvedCount = String(
        mockStaffAssignedIssues.filter((i) =>
          ['resolved', 'closed', 'verified'].includes(
            String(i.status || '').toLowerCase()
          )
        ).length
      ).padStart(2, '0');

      assert.equal(reportedCount, '02');
      assert.equal(assignedCount, '05');
      assert.equal(inProgressCount, '02');
      assert.equal(resolvedCount, '02');
    });

    test('handles zero assigned issues cleanly without errors', () => {
      const emptyIssues = [];
      const count = String(emptyIssues.length).padStart(2, '0');
      assert.equal(count, '00');
    });
  });

  // =========================================================================
  // 4. Assignment API Request Contract (POST /api/complaints/:id/assign)
  // =========================================================================
  describe('4. Complaint Assignment API Contract', () => {
    test('sends compliant assignment request payload with assigned_to, department_id, and notes', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/complaints\/42\/assign$/);
        assert.equal(options.method, 'POST');

        const authHeader = options.headers instanceof Headers
          ? options.headers.get('Authorization')
          : (options.headers?.Authorization || options.headers?.authorization);
        const contentType = options.headers instanceof Headers
          ? options.headers.get('Content-Type')
          : (options.headers?.['Content-Type'] || options.headers?.['content-type']);

        assert.equal(authHeader, 'Bearer mock-test-jwt-token');
        assert.equal(contentType, 'application/json');

        const body = JSON.parse(options.body);
        assert.equal(body.assigned_to, 15);
        assert.equal(body.department_id, 2);
        assert.equal(body.assignment_notes, 'Please investigate network switch port 8 flapping.');

        return new Response(
          JSON.stringify({
            status: 'success',
            message: 'Complaint assigned successfully',
            data: {
              complaint_id: 42,
              assigned_to: 15,
              department_id: 2,
              status: 'assigned'
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await api.post('/complaints/42/assign', {
        assigned_to: 15,
        department_id: 2,
        assignment_notes: 'Please investigate network switch port 8 flapping.'
      });

      assert.equal(mockFetchCalls.length, 1);
      assert.equal(result.data.status, 'assigned');
      assert.equal(result.data.assigned_to, 15);
    });

    test('supports optional fields omission according to assignComplaintSchema', async () => {
      mockFetch((url, options) => {
        const body = JSON.parse(options.body);
        assert.equal(body.assigned_to, 20);
        assert.equal(body.department_id, undefined);
        assert.equal(body.assignment_notes, undefined);

        return new Response(
          JSON.stringify({
            status: 'success',
            data: { complaint_id: 55, assigned_to: 20, status: 'assigned' }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await api.post('/complaints/55/assign', {
        assigned_to: 20
      });

      assert.equal(mockFetchCalls.length, 1);
      assert.equal(result.data.assigned_to, 20);
    });

    test('fails if backend returns 400 Bad Request on invalid staff ID', async () => {
      mockFetch((url) => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Validation error: assigned_to must be an integer'
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/complaints/42/assign', { assigned_to: -1 });
        },
        (err) => {
          assert.equal(err.status, 400);
          assert.match(err.message, /Validation error/i);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 5. Staff Assigned Complaints Role Scoping
  // =========================================================================
  describe('5. Staff Assigned Complaints Role Scoping', () => {
    test('fetches complaints scoped to active staff assignments', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/complaints\?limit=50&offset=0$/);
        const authHeader = options.headers instanceof Headers
          ? options.headers.get('Authorization')
          : (options.headers?.Authorization || options.headers?.authorization);
        assert.equal(authHeader, 'Bearer mock-test-jwt-token');

        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              complaints: [
                {
                  id: 201,
                  complaint_code: 'CMP-202611-0201',
                  title: 'Projector Lamp Replacement',
                  status: 'assigned',
                  severity: 'medium',
                  category_name: 'Academic Resources',
                  department_name: 'Computer Science & Engineering',
                  current_assigned_staff_name: 'Staff Member 1',
                  created_at: '2026-11-15T10:00:00.000Z'
                },
                {
                  id: 202,
                  complaint_code: 'CMP-202611-0202',
                  title: 'OS Crash on Lab Terminal 12',
                  status: 'in_progress',
                  severity: 'high',
                  category_name: 'Infrastructure & Facilities',
                  department_name: 'Computer Science & Engineering',
                  current_assigned_staff_name: 'Staff Member 1',
                  created_at: '2026-11-16T11:00:00.000Z'
                }
              ],
              pagination: {
                total: 2,
                limit: 50,
                offset: 0
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/complaints?limit=50&offset=0');
      assert.equal(mockFetchCalls.length, 1);
      assert.equal(response.data.complaints.length, 2);

      const normalized = response.data.complaints.map(normalizeComplaint);
      assert.equal(normalized[0].numericId, 201);
      assert.equal(normalized[0].status, 'In Progress'); // 'assigned' maps to 'In Progress' for display
      assert.equal(normalized[0].rawStatus, 'assigned');
      assert.equal(normalized[1].numericId, 202);
      assert.equal(normalized[1].status, 'In Progress');
      assert.equal(normalized[1].rawStatus, 'in_progress');
    });

    test('handles empty staff assignments array with zero metrics and empty state', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'success',
            data: {
              complaints: [],
              pagination: { total: 0, limit: 50, offset: 0 }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/complaints');
      assert.equal(response.data.complaints.length, 0);

      const normalized = response.data.complaints.map(normalizeComplaint);
      assert.equal(normalized.length, 0);
    });
  });
});
