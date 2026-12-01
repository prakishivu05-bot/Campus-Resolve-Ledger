import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { api, setTokenProvider, ApiError } from '../src/utils/api.js';

describe('Tasks 16.1 & 16.2 — Resolution Submission, Private Evidence Viewing & Verification Unit Tests', () => {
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
    setTokenProvider(() => 'staff-student-test-jwt-token');
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  });

  // =========================================================================
  // 1. API Client Blob & Attachment Download Tests
  // =========================================================================
  describe('1. API Client — Binary Stream & Blob Handling', () => {
    test('api.getBlob successfully retrieves binary data as Blob with auth header', async () => {
      const mockBinaryContent = new Uint8Array([0x89, 0x50, 0x4e, 0x47]); // PNG header bytes
      mockFetch((url, options) => {
        assert.match(url, /\/api\/resolutions\/12\/attachments\/5$/);
        assert.equal(options.method, 'GET');
        const auth = options.headers.get('Authorization');
        assert.equal(auth, 'Bearer staff-student-test-jwt-token');

        return new Response(mockBinaryContent, {
          status: 200,
          headers: {
            'Content-Type': 'image/png',
            'Content-Disposition': 'attachment; filename="proof.png"'
          }
        });
      });

      const blob = await api.getBlob('/resolutions/12/attachments/5');
      assert.ok(blob instanceof Blob);
      assert.equal(blob.type, 'image/png');
      assert.equal(blob.size, 4);
    });

    test('api.getBlob throws structured ApiError on 404 Not Found error', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Evidence attachment not found or access denied.'
          }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      await assert.rejects(
        async () => {
          await api.getBlob('/resolutions/999/attachments/999');
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 404);
          assert.match(err.message, /Evidence attachment not found/);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 2. Task 16.1 — Staff Resolution Submission with Evidence Upload
  // =========================================================================
  describe('2. Task 16.1 — Staff Resolution Submission & Evidence Upload', () => {
    test('submits resolution with multipart FormData and evidence files', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/complaints\/42\/resolutions$/);
        assert.equal(options.method, 'POST');
        assert.ok(options.body instanceof FormData);

        const auth = options.headers.get('Authorization');
        assert.equal(auth, 'Bearer staff-student-test-jwt-token');

        // Confirm Content-Type was omitted from options.headers so fetch creates boundary
        assert.equal(options.headers.get('Content-Type'), null);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Resolution submitted successfully with evidence. Awaiting student verification.',
            data: {
              resolution: {
                id: 10,
                complaint_id: 42,
                commitment_id: 7,
                submitted_by: 15,
                resolution_description: 'Replaced faulty network switch and restored 1Gbps connectivity to all workstations.',
                status: 'submitted',
                submitted_at: '2026-11-27T15:00:00.000Z',
                complaint_status: 'awaiting_verification',
                evidence: [
                  {
                    id: 1,
                    original_filename: 'switch_speed_test.png',
                    stored_filename: 'f47ac10b-58cc-4372-a567-0e02b2c3d479.png',
                    mime_type: 'image/png',
                    file_size: 154200,
                    uploaded_at: '2026-11-27T15:00:00.000Z'
                  }
                ]
              }
            }
          }),
          {
            status: 201,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const fd = new FormData();
      fd.append('resolution_description', 'Replaced faulty network switch and restored 1Gbps connectivity to all workstations.');
      fd.append('commitment_id', '7');
      const dummyFile = new File(['image-bytes'], 'switch_speed_test.png', { type: 'image/png' });
      fd.append('evidence', dummyFile);

      const response = await api.post('/complaints/42/resolutions', fd);
      assert.equal(response.success, true);
      assert.equal(response.data.resolution.status, 'submitted');
      assert.equal(response.data.resolution.complaint_status, 'awaiting_verification');
      assert.equal(response.data.resolution.evidence.length, 1);
      assert.equal(response.data.resolution.evidence[0].original_filename, 'switch_speed_test.png');
      // Verify storage_path is NOT exposed in the response
      assert.equal(response.data.resolution.evidence[0].storage_path, undefined);
    });

    test('handles 409 Conflict when resolution is already submitted for complaint', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'A resolution is already submitted for this complaint and awaiting verification.'
          }),
          {
            status: 409,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const fd = new FormData();
      fd.append('resolution_description', 'Already replaced faulty switch in lab.');

      await assert.rejects(
        async () => {
          await api.post('/complaints/42/resolutions', fd);
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 409);
          assert.match(err.message, /already submitted/);
          return true;
        }
      );
    });

    test('handles 403 Forbidden when staff is not actively assigned to the complaint', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Forbidden. You are not actively assigned to this complaint.'
          }),
          {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const fd = new FormData();
      fd.append('resolution_description', 'Attempting resolution submission for unassigned issue.');

      await assert.rejects(
        async () => {
          await api.post('/complaints/99/resolutions', fd);
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 403);
          assert.match(err.message, /not actively assigned/);
          return true;
        }
      );
    });

    test('handles 400 Bad Request when description is under 20 characters', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Resolution description must contain at least 20 non-whitespace characters.'
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const fd = new FormData();
      fd.append('resolution_description', 'Fixed it.');

      await assert.rejects(
        async () => {
          await api.post('/complaints/42/resolutions', fd);
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.match(err.message, /at least 20 non-whitespace characters/);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 3. Task 16.2 — Student Resolution Inspection & Private Evidence Viewing
  // =========================================================================
  describe('3. Task 16.2 — Student Resolution Inspection & Evidence Retrieval', () => {
    test('retrieves resolution history with evidence metadata for student complaint', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/complaints\/42\/resolutions$/);
        assert.equal(options.method, 'GET');

        return new Response(
          JSON.stringify({
            success: true,
            data: {
              resolutions: [
                {
                  id: 10,
                  complaint_id: 42,
                  commitment_id: 7,
                  submitted_by: {
                    id: 15,
                    full_name: 'Dr. Suresh Kumar'
                  },
                  resolution_description: 'Replaced faulty network switch and restored 1Gbps connectivity to all workstations.',
                  status: 'submitted',
                  submitted_at: '2026-11-27T15:00:00.000Z',
                  evidence: [
                    {
                      id: 1,
                      original_filename: 'switch_speed_test.png',
                      stored_filename: 'uuid.png',
                      mime_type: 'image/png',
                      file_size: 154200,
                      uploaded_at: '2026-11-27T15:00:00.000Z'
                    }
                  ],
                  verifications: []
                }
              ]
            }
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const response = await api.get('/complaints/42/resolutions');
      assert.equal(response.success, true);
      assert.equal(response.data.resolutions.length, 1);
      const res = response.data.resolutions[0];
      assert.equal(res.id, 10);
      assert.equal(res.submitted_by.full_name, 'Dr. Suresh Kumar');
      assert.equal(res.status, 'submitted');
      assert.equal(res.evidence.length, 1);
      assert.equal(res.evidence[0].original_filename, 'switch_speed_test.png');
      assert.equal(res.evidence[0].mime_type, 'image/png');
      assert.equal(res.evidence[0].file_size, 154200);
      // No server filesystem paths leaked
      assert.equal(res.evidence[0].storage_path, undefined);
    });

    test('handles 404 when student attempts to inspect a complaint they do not own', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Complaint not found.'
          }),
          {
            status: 404,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      await assert.rejects(
        async () => {
          await api.get('/complaints/999/resolutions');
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 404);
          assert.match(err.message, /Complaint not found/);
          return true;
        }
      );
    });
  });

  // =========================================================================
  // 4. Task 16.2 — Student Verification Workflow (Accept & Dispute)
  // =========================================================================
  describe('4. Task 16.2 — Student Verification Workflow', () => {
    test('student accepts resolution, transitioning complaint to closed', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/resolutions\/10\/verify$/);
        assert.equal(options.method, 'POST');
        const payload = JSON.parse(options.body);
        assert.equal(payload.decision, 'accepted');

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Resolution accepted and complaint successfully closed.',
            data: {
              verification: {
                id: 1,
                resolution_id: 10,
                verified_by: 5,
                verification_status: 'accepted',
                remarks: 'Verified by student.',
                verified_at: '2026-11-27T15:30:00.000Z'
              },
              complaint_status: 'closed'
            }
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const response = await api.post('/resolutions/10/verify', {
        decision: 'accepted',
        remarks: 'Verified by student.'
      });

      assert.equal(response.success, true);
      assert.equal(response.data.verification.verification_status, 'accepted');
      assert.equal(response.data.complaint_status, 'closed');
    });

    test('student disputes resolution with >= 15 char remarks, transitioning complaint to reopened', async () => {
      mockFetch((url, options) => {
        assert.match(url, /\/api\/resolutions\/10\/verify$/);
        assert.equal(options.method, 'POST');
        const payload = JSON.parse(options.body);
        assert.equal(payload.decision, 'disputed');
        assert.ok(payload.remarks.length >= 15);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Resolution disputed and complaint reopened for staff investigation.',
            data: {
              verification: {
                id: 2,
                resolution_id: 10,
                verified_by: 5,
                verification_status: 'disputed',
                remarks: 'The switch in section B still has packet loss and intermittent drops.',
                verified_at: '2026-11-27T15:45:00.000Z'
              },
              complaint_status: 'reopened'
            }
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      const response = await api.post('/resolutions/10/verify', {
        decision: 'disputed',
        remarks: 'The switch in section B still has packet loss and intermittent drops.'
      });

      assert.equal(response.success, true);
      assert.equal(response.data.verification.verification_status, 'disputed');
      assert.equal(response.data.complaint_status, 'reopened');
    });

    test('rejects dispute with missing or too short remarks (< 15 characters)', async () => {
      mockFetch(() => {
        return new Response(
          JSON.stringify({
            status: 'fail',
            message: 'Dispute remarks are mandatory and must contain at least 15 meaningful characters.'
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' }
          }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/resolutions/10/verify', {
            decision: 'disputed',
            remarks: 'Still broken'
          });
        },
        (err) => {
          assert.ok(err instanceof ApiError);
          assert.equal(err.status, 400);
          assert.match(err.message, /at least 15 meaningful characters/);
          return true;
        }
      );
    });
  });
});
