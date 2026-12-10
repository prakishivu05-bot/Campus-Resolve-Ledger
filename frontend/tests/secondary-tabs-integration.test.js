import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { api, setTokenProvider, ApiError } from '../src/utils/api.js';
import {
  mapAdminComplaintRow,
  mapHodComplaintRow,
  filterHistoricalComplaints,
  buildStudentProfileData,
  buildFacultyProfileData,
} from '../src/utils/secondary-tabs-helpers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pagesDir = path.resolve(__dirname, '../src/pages');

describe('Task 25 — Secondary Dashboard Tabs Integration & Static Data Removal', () => {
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
    setTokenProvider(() => 'mock-jwt-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  describe('1. Zero Hardcoded Sample Records Verification', () => {
    test('All 5 components and AdminDashboard contain no fabricated sample records or hardcoded profile identities', () => {
      const forbiddenTokens = [
        'CLR-0041',
        'CLR-0051',
        'CLR-0010',
        'Amulya K A',
        '1BI24CS001',
        'FAC-001',
        '9876543210',
        'SAMPLE COMPLAINT DATA',
        'SAMPLE RESOLUTION DATA',
      ];

      const filesToCheck = [
        'AllComplaints.jsx',
        'ResolutionVerification.jsx',
        'ComplaintHistory.jsx',
        'MyProfile.jsx',
        'FacultyMyProfile.jsx',
      ];

      for (const file of filesToCheck) {
        const content = fs.readFileSync(path.join(pagesDir, file), 'utf8');
        for (const token of forbiddenTokens) {
          assert.equal(
            content.includes(token),
            false,
            `${file} must not contain hardcoded sample token "${token}"`
          );
        }
      }

      const adminDash = fs.readFileSync(path.join(pagesDir, 'AdminDashboard.jsx'), 'utf8');
      assert.equal(
        adminDash.includes("name: 'Resolution Verification'"),
        false,
        'AdminDashboard must hide/remove unsupported Resolution Verification tab'
      );
    });

    test('All 4 live components handle loading, empty, error, and authorization boundaries', () => {
      const allComplaints = fs.readFileSync(path.join(pagesDir, 'AllComplaints.jsx'), 'utf8');
      assert.ok(allComplaints.includes("user?.role === 'Administrator'"));
      assert.ok(allComplaints.includes('Loading complaints...'));
      assert.ok(allComplaints.includes('No complaints match your filters.'));

      const history = fs.readFileSync(path.join(pagesDir, 'ComplaintHistory.jsx'), 'utf8');
      assert.ok(history.includes("user?.role === 'Student'"));
      assert.ok(history.includes('Loading complaint history...'));
      assert.ok(history.includes('No historical records found'));

      const myProfile = fs.readFileSync(path.join(pagesDir, 'MyProfile.jsx'), 'utf8');
      assert.ok(myProfile.includes('useAuth'));
      assert.ok(myProfile.includes('buildStudentProfileData'));

      const facultyProfile = fs.readFileSync(path.join(pagesDir, 'FacultyMyProfile.jsx'), 'utf8');
      assert.ok(facultyProfile.includes('useAuth'));
      assert.ok(facultyProfile.includes('buildFacultyProfileData'));
    });
  });

  describe('2. AllComplaints.jsx — Administrator API Mapping & Boundary', () => {
    test('maps real backend complaint rows and status_history accurately', () => {
      const mapped = mapAdminComplaintRow({
        id: 42,
        complaint_code: 'CRL-0042',
        title: 'Network Switch Down',
        student_name: 'Student A',
        student_identifier: '1RN24CS001',
        department_name: 'CSE',
        department_id: 2,
        category_name: 'IT Infrastructure',
        severity: 'high',
        status: 'in_progress',
        location: 'Lab 3',
        description: 'Switch offline',
        current_assigned_staff_name: 'Staff Member',
        created_at: '2026-11-28T10:00:00Z',
        status_history: [
          {
            previous_status: 'submitted',
            new_status: 'assigned',
            changed_at: '2026-11-28T11:00:00Z',
            remarks: 'Assigned to Lab Staff',
          },
        ],
      });

      assert.equal(mapped.numericId, 42);
      assert.equal(mapped.id, 'CRL-0042');
      assert.equal(mapped.priority, 'High');
      assert.equal(mapped.status, 'In Progress');
      assert.equal(mapped.rawStatus, 'in_progress');
      assert.equal(mapped.assignedStaff, 'Staff Member');
      assert.equal(mapped.history.length, 1);
      assert.equal(mapped.history[0].label, 'Submitted → Assigned');
    });

    test('fetches paginated complaints from GET /api/complaints and handles 403 unauthorized', async () => {
      mockFetch(async (url) => {
        if (url.includes('page=1')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: [{ id: 10, complaint_code: 'CRL-0010', title: 'Live Issue', status: 'submitted' }],
              pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNextPage: false, hasPrevPage: false },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ success: false, message: 'Access denied' }),
          { status: 403, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const okRes = await api.get('/complaints?page=1&limit=10');
      assert.equal(okRes.data.length, 1);
      assert.equal(mapAdminComplaintRow(okRes.data[0]).id, 'CRL-0010');

      await assert.rejects(
        () => api.get('/complaints?page=2&limit=10'),
        (err) => err instanceof ApiError && err.status === 403
      );
    });
  });

  describe('3. ComplaintHistory.jsx — Student Scoped Historical Outcomes', () => {
    test('filters only resolved, closed, and rejected records from backend response', () => {
      const filtered = filterHistoricalComplaints([
        { id: 1, complaint_code: 'CRL-1', status: 'submitted', title: 'Active 1' },
        { id: 2, complaint_code: 'CRL-2', status: 'in_progress', title: 'Active 2' },
        { id: 3, complaint_code: 'CRL-3', status: 'resolved', title: 'Done 1' },
        { id: 4, complaint_code: 'CRL-4', status: 'closed', title: 'Done 2' },
        { id: 5, complaint_code: 'CRL-5', status: 'rejected', title: 'Done 3' },
      ]);

      assert.equal(filtered.length, 3);
      assert.deepEqual(
        filtered.map((c) => c.rawStatus),
        ['resolved', 'closed', 'rejected']
      );
    });

    test('handles empty array gracefully', () => {
      assert.deepEqual(filterHistoricalComplaints([]), []);
      assert.deepEqual(filterHistoricalComplaints(null), []);
    });
  });

  describe('4. MyProfile.jsx & FacultyMyProfile.jsx — Authenticated User Mapping', () => {
    test('buildStudentProfileData maps backend user and handles missing optional fields without inventing values', () => {
      const full = buildStudentProfileData({
        id: 12,
        full_name: 'Test Student',
        student_identifier: '1RN24CS100',
        department_name: 'Computer Science',
        email: 'student@campus.edu',
        role: 'Student',
        created_at: '2026-08-15T00:00:00Z',
      });
      assert.equal(full.fullName, 'Test Student');
      assert.equal(full.usn, '1RN24CS100');
      assert.equal(full.department, 'Computer Science');
      assert.equal(full.email, 'student@campus.edu');
      assert.equal(full.role, 'Student');
      assert.ok(full.joinedDate.includes('2026'));

      const minimal = buildStudentProfileData({
        id: 13,
        full_name: 'Minimal Student',
        email: 'min@campus.edu',
        role: 'Student',
      });
      assert.equal(minimal.usn, 'Not assigned');
      assert.equal(minimal.department, 'Not assigned');
      assert.equal(minimal.joinedDate, 'Not available');
      assert.equal(buildStudentProfileData(null), null);
    });

    test('buildFacultyProfileData maps backend Staff user and handles missing optional fields', () => {
      const staff = buildFacultyProfileData({
        id: 45,
        full_name: 'Staff Member',
        department_name: 'Electrical',
        email: 'staff@campus.edu',
        role: 'Staff',
        created_at: '2026-01-10T00:00:00Z',
      });
      assert.equal(staff.fullName, 'Staff Member');
      assert.equal(staff.userId, 'ID-45');
      assert.equal(staff.department, 'Electrical');
      assert.equal(staff.role, 'Staff');

      const minimal = buildFacultyProfileData({
        id: 46,
        full_name: 'No Dept Staff',
        email: 'nodept@campus.edu',
      });
      assert.equal(minimal.department, 'Not assigned');
      assert.equal(minimal.joinedDate, 'Not available');
      assert.equal(buildFacultyProfileData(null), null);
    });
  });

  describe('5. Task 27 — HODDashboard Department Complaints Live Integration', () => {
    test('HODDashboard contains zero CLR-0021..CLR-0028 department sample records and handles loading/empty/error/auth', () => {
      const hodDash = fs.readFileSync(path.join(pagesDir, 'HODDashboard.jsx'), 'utf8');
      for (const sampleId of ['CLR-0021', 'CLR-0025', 'CLR-0028', 'CLR-0018', 'CLR-0031', 'CLR-0034', 'CLR-0036']) {
        assert.equal(
          hodDash.includes(sampleId),
          false,
          `HODDashboard.jsx must not contain hardcoded sample ID "${sampleId}"`
        );
      }
      assert.equal(
        hodDash.includes("name: 'Resolution Verification'"),
        false,
        'HODDashboard.jsx must not expose unsupported Resolution Verification tab'
      );
      assert.ok(hodDash.includes("isRoleAllowed(user?.role, ['HOD'])"));
      assert.ok(hodDash.includes('Loading department complaints...'));
      assert.ok(hodDash.includes('Unable to load department complaints'));
      assert.ok(hodDash.includes('mapHodComplaintRow'));
      assert.ok(hodDash.includes('handleViewDepartmentComplaint'));
    });

    test('mapHodComplaintRow maps live department complaint rows accurately', () => {
      const mapped = mapHodComplaintRow({
        id: 77,
        complaint_code: 'CMP-2026-0077',
        title: 'Dept Lab AC Fault',
        student_name: 'Student One',
        student_identifier: '1RN24CS077',
        category_name: 'Infrastructure',
        department_name: 'CSE',
        severity: 'high',
        status: 'assigned',
        current_assigned_staff_name: 'Dr. Staff',
        created_at: '2026-11-28T09:00:00Z',
      });
      assert.equal(mapped.numericId, 77);
      assert.equal(mapped.id, 'CMP-2026-0077');
      assert.equal(mapped.submittedBy, 'Student One');
      assert.equal(mapped.priority, 'High');
      assert.equal(mapped.status, 'Assigned');
      assert.equal(mapped.assignedTo, 'Dr. Staff');
    });

    test('HOD paginated fetch & detail fetch reuse /api/complaints and enforce 403/404 boundary', async () => {
      mockFetch(async (url) => {
        if (url.includes('/complaints/77')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { complaint: { id: 77, complaint_code: 'CMP-2026-0077', title: 'Dept Lab AC Fault', status: 'assigned' } },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('/complaints/999')) {
          return new Response(
            JSON.stringify({ success: false, message: 'Complaint not found in your department.' }),
            { status: 404, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            success: true,
            data: [{ id: 77, complaint_code: 'CMP-2026-0077', title: 'Dept Lab AC Fault', status: 'assigned' }],
            pagination: { total: 1, page: 1, limit: 10, totalPages: 1, hasNextPage: false, hasPrevPage: false },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const listRes = await api.get('/complaints?page=1&limit=10');
      assert.equal(listRes.data.length, 1);
      assert.equal(mapHodComplaintRow(listRes.data[0]).id, 'CMP-2026-0077');

      const detailRes = await api.get('/complaints/77');
      assert.equal(detailRes.data.complaint.id, 77);

      await assert.rejects(
        () => api.get('/complaints/999'),
        (err) => err instanceof ApiError && err.status === 404
      );
    });
  });
});
