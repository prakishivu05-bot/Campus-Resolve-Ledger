import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComplaint } from '../src/utils/complaint-normalizer.js';
import {
  resolveCategoryId,
  CATEGORY_NAME_TO_ID,
  INSTITUTIONAL_CATEGORIES
} from '../src/utils/complaint-categories.js';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';

describe('Tasks 12.1 & 12.2 — Student Complaint Integration Unit Tests', () => {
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
    setTokenProvider(() => 'mock-student-jwt-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  // 1. Data Normalization Tests
  describe('1. Complaint Data Normalization', () => {
    test('normalizes raw MySQL complaint with status mapping and date formatting', () => {
      const raw = {
        id: 42,
        complaint_code: 'CMP-202611-0042',
        title: 'Projector flickering in Room 204',
        description: 'The projector turns off intermittently during presentations.',
        category_id: 1,
        category_name: 'Infrastructure & Facilities',
        department_name: 'Computer Science & Engineering',
        current_assigned_staff_name: 'Dr. Jane Smith',
        location: 'Block A Room 204',
        severity: 'high',
        priority_level: 'high',
        status: 'in_progress',
        created_at: '2026-11-13T10:30:00.000Z',
        student_identifier: '1BI24CS001'
      };

      const normalized = normalizeComplaint(raw);

      assert.equal(normalized.id, 'CMP-202611-0042');
      assert.equal(normalized.numericId, 42);
      assert.equal(normalized.title, 'Projector flickering in Room 204');
      assert.equal(normalized.category, 'Infrastructure & Facilities');
      assert.equal(normalized.status, 'In Progress');
      assert.equal(normalized.rawStatus, 'in_progress');
      assert.equal(normalized.priority, 'High');
      assert.equal(normalized.assignedDepartment, 'Computer Science & Engineering');
      assert.equal(normalized.assignedTo, 'Dr. Jane Smith');
      assert.match(normalized.date, /Nov 2026/);
    });

    test('handles submitted and under_review as Pending status', () => {
      const norm1 = normalizeComplaint({ status: 'submitted' });
      assert.equal(norm1.status, 'Pending');

      const norm2 = normalizeComplaint({ status: 'under_review' });
      assert.equal(norm2.status, 'Pending');
    });

    test('handles resolved and closed as Resolved status', () => {
      const norm1 = normalizeComplaint({ status: 'resolved' });
      assert.equal(norm1.status, 'Resolved');

      const norm2 = normalizeComplaint({ status: 'closed' });
      assert.equal(norm2.status, 'Resolved');
    });

    test('handles null or missing fields gracefully', () => {
      assert.equal(normalizeComplaint(null), null);
      const empty = normalizeComplaint({});
      assert.equal(empty.title, 'Untitled Complaint');
      assert.equal(empty.status, 'Pending');
      assert.equal(empty.date, 'Not available');
    });
  });

  // 2. Category Resolution & Verification Tests
  describe('2. Category Resolution & Institutional Mappings', () => {
    test('resolves canonical MySQL category names to verified database IDs', () => {
      assert.equal(resolveCategoryId('Infrastructure & Facilities'), 1);
      assert.equal(resolveCategoryId('Academic & Examinations'), 2);
      assert.equal(resolveCategoryId('Hostel & Residential'), 3);
      assert.equal(resolveCategoryId('Cafeteria & Food Services'), 4);
      assert.equal(resolveCategoryId('IT & Network Services'), 5);
      assert.equal(resolveCategoryId('Transportation & Parking'), 6);
      assert.equal(resolveCategoryId('Library & Information Resources'), 7);
      assert.equal(resolveCategoryId('Administrative & Student Accounts'), 8);
    });

    test('maps existing form options seamlessly to active database category IDs', () => {
      assert.equal(resolveCategoryId('Infrastructure'), 1);
      assert.equal(resolveCategoryId('Facilities'), 1);
      assert.equal(resolveCategoryId('Academics'), 2);
      assert.equal(resolveCategoryId('IT Support'), 5);
      assert.equal(resolveCategoryId('Hostel'), 3);
      assert.equal(resolveCategoryId('Library'), 7);
      assert.equal(resolveCategoryId('Cleanliness'), 1);
      assert.equal(resolveCategoryId('Electrical'), 1);
      assert.equal(resolveCategoryId('Other'), 8);
    });

    test('accepts direct numeric category ID when provided', () => {
      assert.equal(resolveCategoryId(3), 3);
      assert.equal(resolveCategoryId(5), 5);
    });
  });

  // 3. Task 12.1 — Real Complaint Retrieval & Filtering Tests
  describe('3. Real Complaint Retrieval via API Client', () => {
    test('fetches complaints scoped to authenticated student session without client ID', async () => {
      const mockApiComplaints = [
        {
          id: 10,
          complaint_code: 'CMP-202611-0010',
          title: 'Classroom Projector Issue',
          category_id: 1,
          category_name: 'Infrastructure & Facilities',
          department_name: 'CSE',
          location: 'Room 204',
          severity: 'medium',
          status: 'submitted',
          created_at: '2026-11-10T08:00:00.000Z'
        },
        {
          id: 11,
          complaint_code: 'CMP-202611-0011',
          title: 'Water Cooler Maintenance',
          category_id: 1,
          category_name: 'Infrastructure & Facilities',
          department_name: 'Civil',
          location: 'Ground Floor',
          severity: 'high',
          status: 'in_progress',
          created_at: '2026-11-11T09:00:00.000Z'
        }
      ];

      mockFetch(async (url, options) => {
        assert.equal(url.includes('/complaints'), true);
        assert.equal(options.method, 'GET');

        // Verify Bearer authorization header injected
        const authHeader = options.headers?.get
          ? options.headers.get('Authorization')
          : options.headers?.['Authorization'];
        assert.equal(authHeader, 'Bearer mock-student-jwt-token');

        // Verify no client-supplied student ID parameter in URL query
        assert.equal(url.includes('student_id='), false);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Complaints retrieved successfully.',
            data: mockApiComplaints,
            pagination: { page: 1, limit: 50, total: 2, totalPages: 1 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/complaints?limit=50');
      assert.equal(response.success, true);
      assert.equal(response.data.length, 2);

      const normalized = response.data.map(normalizeComplaint);
      assert.equal(normalized[0].status, 'Pending');
      assert.equal(normalized[1].status, 'In Progress');
    });

    test('handles empty complaint list for new student account', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: true,
            message: 'Complaints retrieved successfully.',
            data: [],
            pagination: { page: 1, limit: 50, total: 0, totalPages: 1 }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.get('/complaints?limit=50');
      assert.equal(response.success, true);
      assert.equal(response.data.length, 0);
    });

    test('handles 401 Unauthorized when session token expires', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Authentication token has expired. Please sign in again.'
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.get('/complaints');
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 401);
          assert.match(err.message, /expired/);
          return true;
        }
      );
    });

    test('calculates dashboard metrics accurately across status buckets', () => {
      const items = [
        normalizeComplaint({ status: 'submitted' }),
        normalizeComplaint({ status: 'under_review' }),
        normalizeComplaint({ status: 'in_progress' }),
        normalizeComplaint({ status: 'assigned' }),
        normalizeComplaint({ status: 'awaiting_verification' }),
        normalizeComplaint({ status: 'resolved' }),
        normalizeComplaint({ status: 'closed' })
      ];

      const pendingCount = items.filter(
        (c) => c.status === 'Pending' || c.rawStatus === 'submitted' || c.rawStatus === 'under_review'
      ).length;

      const progressCount = items.filter(
        (c) => c.status === 'In Progress' || ['assigned', 'in_progress', 'awaiting_verification', 'reopened'].includes(c.rawStatus)
      ).length;

      const resolvedCount = items.filter(
        (c) => c.status === 'Resolved' || ['resolved', 'closed'].includes(c.rawStatus)
      ).length;

      assert.equal(items.length, 7);
      assert.equal(pendingCount, 2);
      assert.equal(progressCount, 3);
      assert.equal(resolvedCount, 2);
    });
  });

  // 4. Task 12.2 — Real Complaint Submission Tests
  describe('4. Genuine Complaint Submission via POST /complaints', () => {
    test('submits valid complaint with strict backend fields and receives 201 Created', async () => {
      const complaintSubmission = {
        title: 'Air conditioner leaking in Lab 3',
        description: 'Water has been leaking onto workstations for the past 2 days.',
        category_id: 1,
        location: 'Computer Lab 3, 2nd Floor',
        severity: 'high'
      };

      mockFetch(async (url, options) => {
        assert.equal(url.endsWith('/complaints'), true);
        assert.equal(options.method, 'POST');

        const body = JSON.parse(options.body);
        assert.equal(body.title, 'Air conditioner leaking in Lab 3');
        assert.equal(body.category_id, 1);
        assert.equal(body.location, 'Computer Lab 3, 2nd Floor');
        assert.equal(body.severity, 'high');

        // Disallow client-controlled ownership or status injection
        assert.equal(body.student_id, undefined);
        assert.equal(body.status, undefined);
        assert.equal(body.complaint_code, undefined);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Complaint submitted successfully.',
            data: {
              complaint: {
                id: 105,
                complaint_code: 'CMP-202611-0105',
                student_id: 12,
                title: body.title,
                description: body.description,
                category_id: body.category_id,
                category_name: 'Infrastructure & Facilities',
                location: body.location,
                severity: body.severity,
                status: 'submitted',
                created_at: new Date().toISOString()
              }
            }
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const result = await api.post('/complaints', complaintSubmission);
      assert.equal(result.success, true);
      assert.equal(result.data.complaint.complaint_code, 'CMP-202611-0105');
      assert.equal(result.data.complaint.status, 'submitted');
    });

    test('backend rejects invalid or short titles with 400 Bad Request', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Validation failed.',
            errors: [{ field: 'title', message: 'Title must be at least 5 characters.' }]
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/complaints', {
            title: 'Bad',
            description: 'This is a description that is long enough.',
            category_id: 1,
            location: 'Lab 1'
          });
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.match(err.message, /Validation failed/);
          return true;
        }
      );
    });

    test('backend rejects unauthenticated submissions with 401', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Authentication required.'
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/complaints', {
            title: 'Valid Complaint Title',
            description: 'Valid description that exceeds ten characters.',
            category_id: 1,
            location: 'Main Block'
          });
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 401);
          return true;
        }
      );
    });
  });
});
