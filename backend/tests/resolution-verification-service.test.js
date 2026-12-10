import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { ResolutionService } from '../src/services/resolution.service.js';
import { RESOLUTION_UPLOAD_DIR } from '../src/middleware/upload.js';

describe('Task 8.2B — Student Resolution Verification & Complaint Closure (Unit & Service Tests)', () => {
  const studentOwner = { id: 50, role: 'Student', department_id: 2 };
  const studentOther = { id: 51, role: 'Student', department_id: 2 };
  const staffAssigned = { id: 10, role: 'Staff', department_id: 2 };
  const staffUnassigned = { id: 11, role: 'Staff', department_id: 2 };
  const hodSameDept = { id: 20, role: 'Department Head', department_id: 2 };
  const hodOtherDept = { id: 21, role: 'Department Head', department_id: 9 };
  const adminUser = { id: 1, role: 'Administrator', department_id: null };

  const validDisputeRemarks = 'The air conditioning is still blowing warm air and the condenser fan is not spinning.';

  // Mock DB factory
  function createMockDb({
    complaints = [],
    resolutions = [],
    attachments = [],
    verifications = [],
    insertVerificationId = 401,
    failOnQuery = null
  } = {}) {
    let txBegun = false;
    let txCommitted = false;
    let txRolledBack = false;
    const executedQueries = [];

    const mockConnection = {
      beginTransaction: async () => {
        txBegun = true;
      },
      commit: async () => {
        txCommitted = true;
      },
      rollback: async () => {
        txRolledBack = true;
      },
      release: () => {},
      query: async (sql, params) => {
        executedQueries.push({ sql, params });

        if (failOnQuery && sql.includes(failOnQuery)) {
          throw new Error(`Simulated database failure on: ${failOnQuery}`);
        }

        if (sql.includes('FROM complaints')) {
          return [complaints];
        }
        if (sql.includes('FROM resolutions')) {
          return [resolutions];
        }
        if (sql.includes('FROM attachments')) {
          return [attachments];
        }
        if (sql.includes('FROM resolution_verifications')) {
          return [verifications];
        }
        if (sql.includes('UPDATE resolutions')) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO resolution_verifications')) {
          return [{ insertId: insertVerificationId }];
        }
        if (sql.includes('UPDATE complaints')) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO complaint_status_history')) {
          return [{ insertId: 701 }];
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          return [{ insertId: 801 }];
        }
        return [[]];
      }
    };

    const mockPool = {
      getConnection: async () => mockConnection,
      query: async (sql, params) => mockConnection.query(sql, params)
    };

    return {
      mockPool,
      mockConnection,
      executedQueries,
      getTxState: () => ({ txBegun, txCommitted, txRolledBack })
    };
  }

  // =========================================================================
  // 1. History & Access Scoping Tests
  // =========================================================================
  describe('1. Resolution History & Scoped Access', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification',
      current_assigned_to: 10
    };

    const mockResolutions = [
      {
        id: 101,
        complaint_id: 1,
        commitment_id: 88,
        submitted_by: 10,
        submitter_name: 'Alice Staff',
        submitter_email: 'alice@campus.edu',
        resolution_description: 'Replaced electrical panel breaker and inspected voltage.',
        status: 'submitted',
        submitted_at: new Date('2026-11-20T10:00:00Z')
      }
    ];

    const mockAttachments = [
      {
        id: 501,
        resolution_id: 101,
        original_filename: 'repair.png',
        stored_filename: 'uuid-1.png',
        mime_type: 'image/png',
        file_size: 1024,
        storage_path: 'uploads/resolutions/uuid-1.png',
        uploaded_at: new Date('2026-11-20T10:00:00Z')
      }
    ];

    test('1. Complaint-owning Student can view resolution history', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions,
        attachments: mockAttachments
      });

      const list = await ResolutionService.getResolutionsForComplaint(1, studentOwner, mockPool);
      assert.equal(list.length, 1);
      assert.equal(list[0].id, 101);
      assert.equal(list[0].evidence.length, 1);
      assert.equal(list[0].evidence[0].storage_path, undefined, 'storage_path must not leak');
    });

    test('2. Unrelated Student receives 404 Not Found to prevent enumeration', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions
      });

      await assert.rejects(
        async () => ResolutionService.getResolutionsForComplaint(1, studentOther, mockPool),
        (err) => err.status === 404 && err.message.includes('Complaint not found')
      );
    });

    test('3. Assigned Staff can view resolution history', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions,
        attachments: mockAttachments
      });

      const list = await ResolutionService.getResolutionsForComplaint(1, staffAssigned, mockPool);
      assert.equal(list.length, 1);
      assert.equal(list[0].id, 101);
    });

    test('4. Unassigned Staff cannot view resolution history (403 Forbidden)', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions
      });

      await assert.rejects(
        async () => ResolutionService.getResolutionsForComplaint(1, staffUnassigned, mockPool),
        (err) => err.status === 403 && err.message.includes('actively assigned')
      );
    });

    test('5. HOD department boundary enforced (same dept passes, other dept receives 403)', async () => {
      const { mockPool: passPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions
      });
      const list = await ResolutionService.getResolutionsForComplaint(1, hodSameDept, passPool);
      assert.equal(list.length, 1);

      const { mockPool: failPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions
      });
      await assert.rejects(
        async () => ResolutionService.getResolutionsForComplaint(1, hodOtherDept, failPool),
        (err) => err.status === 403 && err.message.includes('within their department')
      );
    });

    test('6. Administrator can view resolution history globally', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions,
        attachments: mockAttachments
      });

      const list = await ResolutionService.getResolutionsForComplaint(1, adminUser, mockPool);
      assert.equal(list.length, 1);
    });

    test('7. Individual resolution detail is correctly scoped', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: mockResolutions,
        attachments: mockAttachments
      });

      const res = await ResolutionService.getResolutionById(101, studentOwner, mockPool);
      assert.equal(res.id, 101);
      assert.equal(res.submitted_by.full_name, 'Alice Staff');
      assert.equal(res.evidence.length, 1);

      // Unrelated student receives 404
      await assert.rejects(
        async () => ResolutionService.getResolutionById(101, studentOther, mockPool),
        (err) => err.status === 404
      );
    });

    test('8. Evidence download authorization enforced and path traversal prevented', async () => {
      // Create a temporary file on disk within RESOLUTION_UPLOAD_DIR
      const tempFilename = 'test-evidence-download.png';
      const tempPath = path.join(RESOLUTION_UPLOAD_DIR, tempFilename);
      fs.writeFileSync(tempPath, 'VALID_EVIDENCE_CONTENT');

      const mockAttachmentRow = {
        id: 501,
        resolution_id: 101,
        original_filename: 'evidence.png',
        stored_filename: tempFilename,
        mime_type: 'image/png',
        file_size: 22,
        storage_path: `uploads/resolutions/${tempFilename}`
      };

      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolutions[0]],
        attachments: [mockAttachmentRow]
      });

      // Owner student succeeds
      const result = await ResolutionService.getEvidenceAttachment(101, 501, studentOwner, mockPool);
      assert.equal(result.attachment.id, 501);
      assert.equal(result.filePath, tempPath);

      // Unrelated student receives 404
      await assert.rejects(
        async () => ResolutionService.getEvidenceAttachment(101, 501, studentOther, mockPool),
        (err) => err.status === 404
      );

      // Unassigned staff receives 403
      await assert.rejects(
        async () => ResolutionService.getEvidenceAttachment(101, 501, staffUnassigned, mockPool),
        (err) => err.status === 403
      );

      // Test 28: Path traversal is blocked if storage_path escapes RESOLUTION_UPLOAD_DIR
      const maliciousAttachment = {
        ...mockAttachmentRow,
        id: 502,
        storage_path: '../../etc/passwd'
      };
      const { mockPool: traversalPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolutions[0]],
        attachments: [maliciousAttachment]
      });
      await assert.rejects(
        async () => ResolutionService.getEvidenceAttachment(101, 502, studentOwner, traversalPool),
        (err) => err.status === 400 && err.message.includes('Invalid storage path')
      );

      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    });
  });

  // =========================================================================
  // 2. Acceptance Workflow Tests
  // =========================================================================
  describe('2. Resolution Acceptance Workflow', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification'
    };

    const mockResolution = {
      id: 101,
      complaint_id: 1,
      status: 'submitted',
      submitted_by: 10
    };

    test('9-15. Owner Student-only acceptance does NOT close complaint (awaits HOD confirmation)', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution],
        insertVerificationId: 601
      });

      const res = await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted', remarks: 'Work looks clean and fully functional. Thank you!' },
        studentOwner,
        '127.0.0.1',
        mockPool
      );

      // Student-only acceptance must NOT close the complaint or mark resolution accepted
      assert.equal(res.decision, 'accepted');
      assert.equal(res.resolution_status, 'submitted');
      assert.equal(res.complaint_status, 'awaiting_verification');
      assert.equal(res.dual_confirmation_pending, true);
      assert.equal(res.awaiting_role, 'Department Head');
      // 11. Verification row is returned and persisted
      assert.equal(res.verification.id, 601);
      assert.equal(res.verification.verification_status, 'accepted');

      const tx = getTxState();
      assert.equal(tx.txBegun, true);
      assert.equal(tx.txCommitted, true);

      // Verify Resolution & Complaint were NOT closed
      const resUpdate = executedQueries.find((q) => q.sql.includes('UPDATE resolutions') && q.sql.includes("'accepted'"));
      assert.equal(resUpdate, undefined, 'Resolution must remain submitted without HOD confirmation');

      const cmpUpdate = executedQueries.find((q) => q.sql.includes('UPDATE complaints') && q.sql.includes("status = 'closed'"));
      assert.equal(cmpUpdate, undefined, 'Complaint must NOT be closed on Student-only confirmation');

      // Verify Verification INSERT
      const verInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO resolution_verifications'));
      assert.equal(verInsert.params[0], 101); // resolution_id
      assert.equal(verInsert.params[1], 50); // verified_by
      assert.ok(verInsert.params[2].includes('Work looks clean')); // remarks

      // Acceptance audit entry written
      const auditInserts = executedQueries.filter((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.equal(auditInserts.length, 1);
      assert.equal(auditInserts[0].params[3], 'resolution_accepted');
    });

    test('15b. Dual confirmation: Owner Student acceptance WITH prior HOD confirmation closes complaint', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution],
        verifications: [{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }],
        insertVerificationId: 602
      });

      const res = await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted', remarks: 'Work looks clean and fully functional. Thank you!' },
        studentOwner,
        '127.0.0.1',
        mockPool
      );

      assert.equal(res.decision, 'accepted');
      assert.equal(res.resolution_status, 'accepted');
      assert.equal(res.complaint_status, 'closed');
      assert.equal(res.verification.id, 602);

      const tx = getTxState();
      assert.equal(tx.txBegun, true);
      assert.equal(tx.txCommitted, true);

      const resUpdate = executedQueries.find((q) => q.sql.includes('UPDATE resolutions') && q.sql.includes("'accepted'"));
      assert.ok(resUpdate, 'Resolution must be updated to accepted');

      const cmpUpdate = executedQueries.find((q) => q.sql.includes('UPDATE complaints') && q.sql.includes("status = 'closed'"));
      assert.ok(cmpUpdate.sql.includes('closed_at = CURRENT_TIMESTAMP'), 'closed_at must be populated');

      const histInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO complaint_status_history'));
      assert.equal(histInsert.params[0], 1);
      assert.equal(histInsert.params[1], 50);

      const auditInserts = executedQueries.filter((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.equal(auditInserts.length, 2);
      assert.ok(auditInserts.find((q) => q.params[3] === 'resolution_accepted'));
      assert.ok(auditInserts.find((q) => q.params[3] === 'complaint_closed'));
    });
  });

  // =========================================================================
  // 3. Dispute Workflow Tests
  // =========================================================================
  describe('3. Resolution Dispute Workflow', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification'
    };

    const mockResolution = {
      id: 101,
      complaint_id: 1,
      status: 'submitted',
      submitted_by: 10
    };

    test('16-21. Owner Student can dispute with meaningful remarks: resolution becomes disputed, complaint reopened, history & audit written', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution],
        insertVerificationId: 602
      });

      const res = await ResolutionService.verifyResolution(
        101,
        { decision: 'disputed', remarks: validDisputeRemarks },
        studentOwner,
        '127.0.0.1',
        mockPool
      );

      // 18. Resolution becomes disputed
      assert.equal(res.decision, 'disputed');
      assert.equal(res.resolution_status, 'disputed');
      // 20. Complaint becomes reopened
      assert.equal(res.complaint_status, 'reopened');
      // 19. Verification row stores remarks
      assert.equal(res.verification.id, 602);
      assert.equal(res.verification.verification_status, 'disputed');
      assert.equal(res.verification.remarks, validDisputeRemarks);

      const tx = getTxState();
      assert.equal(tx.txBegun, true);
      assert.equal(tx.txCommitted, true);

      // Verify Resolution UPDATE to disputed
      const resUpdate = executedQueries.find((q) => q.sql.includes('UPDATE resolutions') && q.sql.includes("'disputed'"));
      assert.ok(resUpdate);

      // Verify Verification INSERT
      const verInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO resolution_verifications'));
      assert.equal(verInsert.params[0], 101);
      assert.equal(verInsert.params[1], 50);
      assert.equal(verInsert.params[2], validDisputeRemarks);

      // Verify Complaint UPDATE to reopened
      const cmpUpdate = executedQueries.find((q) => q.sql.includes('UPDATE complaints') && q.sql.includes("status = 'reopened'"));
      assert.ok(cmpUpdate);

      // 21. Status history and audit written
      const histInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO complaint_status_history'));
      assert.equal(histInsert.params[0], 1);
      assert.equal(histInsert.params[1], 50);
      assert.ok(histInsert.params[2].includes(validDisputeRemarks));

      const auditInserts = executedQueries.filter((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.equal(auditInserts.length, 1);
      assert.equal(auditInserts[0].params[3], 'resolution_disputed');
      assert.equal(auditInserts[0].params[2], 101);
    });

    test('17. Dispute reason must contain at least 15 meaningful characters', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution]
      });

      // Too short
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: 'Not fixed' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.name === 'ZodError'
      );

      // Missing remarks
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: '' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.name === 'ZodError'
      );

      // Only whitespace
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: '               ' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.name === 'ZodError'
      );
    });
  });

  // =========================================================================
  // 4. Security, Integrity & Concurrency Tests
  // =========================================================================
  describe('4. Security, Integrity & Concurrency Controls', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification'
    };

    const mockResolution = {
      id: 101,
      complaint_id: 1,
      status: 'submitted',
      submitted_by: 10
    };

    test('22. Staff, HOD, and Admin cannot verify resolutions (403 Forbidden)', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution]
      });

      for (const unauthorizedUser of [staffAssigned, hodSameDept, adminUser]) {
        await assert.rejects(
          async () =>
            ResolutionService.verifyResolution(
              101,
              { decision: 'accepted' },
              unauthorizedUser,
              '127.0.0.1',
              mockPool
            ),
          (err) => err.status === 403 && err.message.includes('Students can verify')
        );
      }
    });

    test('23. Unrelated Student cannot verify resolution (404 Not Found)', async () => {
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution]
      });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOther,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 404 && err.message.includes('Resolution not found')
      );
    });

    test('24. Repeated verification is rejected when resolution is no longer submitted', async () => {
      const alreadyAcceptedRes = { ...mockResolution, status: 'accepted' };
      const { mockPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [alreadyAcceptedRes]
      });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been accepted')
      );

      const alreadyDisputedRes = { ...mockResolution, status: 'disputed' };
      const { mockPool: disputedPool } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [alreadyDisputedRes]
      });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: validDisputeRemarks },
            studentOwner,
            '127.0.0.1',
            disputedPool
          ),
        (err) => err.status === 400 && err.message.includes('already been disputed')
      );
    });

    test('25. Concurrent verification serialization and row locking verification', async () => {
      const { mockPool, executedQueries } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution]
      });

      await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted' },
        studentOwner,
        '127.0.0.1',
        mockPool
      );

      // Verify row locks with FOR UPDATE were requested for both resolution and complaint
      const resLockQuery = executedQueries.find((q) => q.sql.includes('FROM resolutions') && q.sql.includes('FOR UPDATE'));
      assert.ok(resLockQuery, 'Resolution row must be locked with FOR UPDATE');

      const cmpLockQuery = executedQueries.find((q) => q.sql.includes('FROM complaints') && q.sql.includes('FOR UPDATE'));
      assert.ok(cmpLockQuery, 'Complaint row must be locked with FOR UPDATE');
    });

    test('26. Database write failure rolls back transaction completely', async () => {
      const { mockPool, getTxState } = createMockDb({
        complaints: [mockComplaint],
        resolutions: [mockResolution],
        verifications: [{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }],
        failOnQuery: 'UPDATE complaints' // Simulates failure during closure update
      });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        /Simulated database failure/
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true, 'Transaction must be rolled back on write failure');
      assert.equal(tx.txCommitted, false);
    });

    test('27. Rejects verification if complaint is not in awaiting_verification status', async () => {
      const complaintInProgress = { ...mockComplaint, status: 'in_progress' };
      const { mockPool } = createMockDb({
        complaints: [complaintInProgress],
        resolutions: [mockResolution]
      });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes("in 'in_progress' status")
      );
    });
  });

  // =========================================================================
  // 5. Task 8.2B.1 Concurrency, Rollback & Privacy Regression Suite
  // =========================================================================
  describe('5. Task 8.2B.1 Concurrency, Rollback & Privacy Regression Suite', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification'
    };

    const mockResolution = {
      id: 101,
      complaint_id: 1,
      status: 'submitted',
      submitted_by: 10,
      submitter_name: 'Staff Alice',
      submitter_email: 'alice@campus.edu',
      resolution_description: 'Fix completed'
    };

    function createStatefulMockDb({
      initialResolutionStatus = 'submitted',
      initialComplaintStatus = 'awaiting_verification',
      initialVerifications = [{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]
    } = {}) {
      let resolutionStatus = initialResolutionStatus;
      let complaintStatus = initialComplaintStatus;
      let closedAt = null;
      let txBegun = false;
      let txCommitted = false;
      let txRolledBack = false;
      const existingVerifications = [...initialVerifications];
      const verifications = [];
      const statusHistory = [];
      const auditLogs = [];

      const mockConnection = {
        beginTransaction: async () => { txBegun = true; },
        commit: async () => { txCommitted = true; },
        rollback: async () => { txRolledBack = true; },
        release: () => {},
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [existingVerifications];
          }
          if (sql.includes('FROM resolutions')) {
            return [[{
              id: 101,
              complaint_id: 1,
              status: resolutionStatus,
              submitted_by: 10,
              submitter_name: 'Staff Alice',
              submitter_email: 'alice@campus.edu'
            }]];
          }
          if (sql.includes('FROM complaints')) {
            return [[{
              id: 1,
              complaint_code: 'CMP-2026-0001',
              student_id: 50,
              department_id: 2,
              status: complaintStatus,
              closed_at: closedAt
            }]];
          }
          if (sql.includes('UPDATE resolutions')) {
            const match = sql.match(/status\s*=\s*'([^']+)'/);
            if (match) resolutionStatus = match[1];
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO resolution_verifications')) {
            verifications.push(params);
            return [{ insertId: 700 + verifications.length }];
          }
          if (sql.includes('UPDATE complaints')) {
            const match = sql.match(/status\s*=\s*'([^']+)'/);
            if (match) complaintStatus = match[1];
            if (sql.includes('closed_at')) closedAt = new Date().toISOString();
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO complaint_status_history')) {
            statusHistory.push(params);
            return [{ insertId: 800 + statusHistory.length }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            auditLogs.push(params);
            return [{ insertId: 900 + auditLogs.length }];
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConnection,
        query: async (sql, params) => mockConnection.query(sql, params)
      };

      return {
        mockPool,
        getState: () => ({ resolutionStatus, complaintStatus, closedAt, verifications, statusHistory, auditLogs, txBegun, txCommitted, txRolledBack }),
        setStatus: (rStatus, cStatus) => {
          if (rStatus) resolutionStatus = rStatus;
          if (cStatus) complaintStatus = cStatus;
        }
      };
    }

    test('28. Scenario A: Simultaneous acceptances — exactly one succeeds, second is rejected with 400', async () => {
      const db = createStatefulMockDb();

      // First acceptance succeeds
      const result1 = await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted', remarks: 'First acceptance' },
        studentOwner,
        '127.0.0.1',
        db.mockPool
      );
      assert.equal(result1.decision, 'accepted');
      assert.equal(result1.complaint_status, 'closed');

      // Second simultaneous acceptance (unblocked after lock release) sees resolution is already accepted
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted', remarks: 'Second acceptance' },
            studentOwner,
            '127.0.0.1',
            db.mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been accepted')
      );

      const state = db.getState();
      assert.equal(state.verifications.length, 1, 'Only one verification row must be persisted');
      assert.equal(state.statusHistory.length, 1, 'Only one complaint status history row must be persisted');
      assert.equal(state.auditLogs.length, 2, 'Exactly two audit logs (resolution_accepted, complaint_closed)');
    });

    test('29. Scenario B: Simultaneous disputes — exactly one succeeds, second is rejected with 400', async () => {
      const db = createStatefulMockDb();

      // First dispute succeeds
      const result1 = await ResolutionService.verifyResolution(
        101,
        { decision: 'disputed', remarks: validDisputeRemarks },
        studentOwner,
        '127.0.0.1',
        db.mockPool
      );
      assert.equal(result1.decision, 'disputed');
      assert.equal(result1.complaint_status, 'reopened');

      // Second simultaneous dispute (unblocked after lock release) sees resolution is already disputed
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: 'Another dispute reason that should be rejected' },
            studentOwner,
            '127.0.0.1',
            db.mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been disputed')
      );

      const state = db.getState();
      assert.equal(state.verifications.length, 1, 'Only one verification row must be persisted');
      assert.equal(state.statusHistory.length, 1, 'Only one complaint status history row must be persisted');
      assert.equal(state.auditLogs.length, 1, 'Exactly one audit log (resolution_disputed)');
    });

    test('30. Scenario C: Acceptance vs dispute race — winner succeeds, loser rejected with 400', async () => {
      const db = createStatefulMockDb();

      // Acceptance commits first
      const accRes = await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted' },
        studentOwner,
        '127.0.0.1',
        db.mockPool
      );
      assert.equal(accRes.decision, 'accepted');

      // Dispute attempt that was waiting on lock runs next and is rejected
      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: validDisputeRemarks },
            studentOwner,
            '127.0.0.1',
            db.mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been accepted')
      );

      const state = db.getState();
      assert.equal(state.resolutionStatus, 'accepted');
      assert.equal(state.complaintStatus, 'closed');
      assert.ok(state.closedAt, 'closed_at must be populated');
      assert.equal(state.verifications.length, 1);
    });

    test('31. Scenario D: Repeated acceptance request after completion is rejected with 400', async () => {
      const db = createStatefulMockDb({ initialResolutionStatus: 'accepted', initialComplaintStatus: 'closed' });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            db.mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been accepted')
      );
    });

    test('32. Scenario D: Repeated dispute request after completion is rejected with 400', async () => {
      const db = createStatefulMockDb({ initialResolutionStatus: 'disputed', initialComplaintStatus: 'reopened' });

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: validDisputeRemarks },
            studentOwner,
            '127.0.0.1',
            db.mockPool
          ),
        (err) => err.status === 400 && err.message.includes('already been disputed')
      );
    });

    test('33. Partial-write transaction rollback restores resolution status and prevents partial writes', async () => {
      let writeOccurred = false;
      let txRolledBack = false;

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { txRolledBack = true; },
        release: () => {},
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) {
            return [[mockResolution]];
          }
          if (sql.includes('FROM complaints')) {
            return [[mockComplaint]];
          }
          if (sql.includes('INSERT INTO resolution_verifications')) {
            writeOccurred = true;
            return [{ insertId: 701 }];
          }
          if (sql.includes('UPDATE resolutions')) {
            throw new Error('Simulated verification insert error to test rollback');
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        /Simulated verification insert error/
      );

      assert.equal(writeOccurred, true, 'Write occurred in transaction before failure');
      assert.equal(txRolledBack, true, 'Transaction was rolled back after error');
    });

    test('34. No orphaned resolution_verifications records when downstream write fails', async () => {
      let verificationsWritten = false;
      let txRolledBack = false;

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { txRolledBack = true; },
        release: () => {},
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) {
            return [[mockResolution]];
          }
          if (sql.includes('FROM complaints')) {
            return [[mockComplaint]];
          }
          if (sql.includes('UPDATE resolutions')) {
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO resolution_verifications')) {
            verificationsWritten = true;
            return [{ insertId: 701 }];
          }
          if (sql.includes('UPDATE complaints')) {
            throw new Error('Simulated complaint update failure to test orphaned records');
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        /Simulated complaint update failure/
      );

      assert.equal(verificationsWritten, true);
      assert.equal(txRolledBack, true, 'Rollback ensures no orphaned verifications persist in database');
    });

    test('35. No partial complaint_status_history or audit_logs records written on rollback', async () => {
      let historyAttempted = false;
      let txRolledBack = false;

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { txRolledBack = true; },
        release: () => {},
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) {
            return [[mockResolution]];
          }
          if (sql.includes('FROM complaints')) {
            return [[mockComplaint]];
          }
          if (sql.includes('UPDATE resolutions') || sql.includes('UPDATE complaints') || sql.includes('INSERT INTO resolution_verifications')) {
            return [{ affectedRows: 1, insertId: 701 }];
          }
          if (sql.includes('INSERT INTO complaint_status_history')) {
            historyAttempted = true;
            throw new Error('Simulated status history failure');
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool
          ),
        /Simulated status history failure/
      );

      assert.equal(historyAttempted, true);
      assert.equal(txRolledBack, true, 'Audit and status history changes cleanly rolled back');
    });

    test('36. Atomic resolution and complaint status consistency across tables', async () => {
      // Test acceptance consistency
      const dbAcc = createStatefulMockDb();
      await ResolutionService.verifyResolution(
        101,
        { decision: 'accepted' },
        studentOwner,
        '127.0.0.1',
        dbAcc.mockPool
      );
      const accState = dbAcc.getState();
      assert.equal(accState.resolutionStatus, 'accepted');
      assert.equal(accState.complaintStatus, 'closed');
      assert.ok(accState.closedAt, 'closed_at must be populated on acceptance');
      assert.equal(accState.verifications[0][2], 'Resolution accepted by student');

      // Test dispute consistency
      const dbDisp = createStatefulMockDb();
      await ResolutionService.verifyResolution(
        101,
        { decision: 'disputed', remarks: validDisputeRemarks },
        studentOwner,
        '127.0.0.1',
        dbDisp.mockPool
      );
      const dispState = dbDisp.getState();
      assert.equal(dispState.resolutionStatus, 'disputed');
      assert.equal(dispState.complaintStatus, 'reopened');
      assert.equal(dispState.closedAt, null, 'closed_at must be null on dispute');
      assert.equal(dispState.verifications[0][2], validDisputeRemarks);
    });

    test('37. Privacy review: Student response omits submitter email; Staff and Admin response includes email', async () => {
      const mockDb = {
        getConnection: async () => ({
          release: () => {},
          query: async (sql, params) => {
            if (sql.includes('FROM complaints c')) {
              return [[{
                id: 1,
                complaint_code: 'CMP-2026-0001',
                student_id: 50,
                department_id: 2,
                status: 'awaiting_verification',
                current_assigned_to: 10
              }]];
            }
            if (sql.includes('FROM resolutions r')) {
              return [[{
                id: 101,
                complaint_id: 1,
                commitment_id: 88,
                submitted_by: 10,
                submitter_name: 'Staff Alice',
                submitter_email: 'alice@campus.edu',
                resolution_description: 'Fix done',
                status: 'submitted',
                submitted_at: new Date('2026-11-20T10:00:00Z')
              }]];
            }
            if (sql.includes('FROM attachments')) return [[]];
            if (sql.includes('FROM resolution_verifications')) return [[]];
            return [[]];
          }
        })
      };

      // Student view
      const studentHistory = await ResolutionService.getResolutionsForComplaint(1, studentOwner, mockDb);
      assert.equal(studentHistory[0].submitted_by.email, undefined, 'Student history must not expose submitter email');
      assert.equal(studentHistory[0].submitted_by.id, 10);
      assert.equal(studentHistory[0].submitted_by.full_name, 'Staff Alice');

      const studentDetail = await ResolutionService.getResolutionById(101, studentOwner, mockDb);
      assert.equal(studentDetail.submitted_by.email, undefined, 'Student detail must not expose submitter email');
      assert.equal(studentDetail.submitted_by.full_name, 'Staff Alice');

      // Staff view (internal accountability)
      const staffDetail = await ResolutionService.getResolutionById(101, staffAssigned, mockDb);
      assert.equal(staffDetail.submitted_by.email, 'alice@campus.edu', 'Staff detail must include submitter email');

      // Admin view
      const adminDetail = await ResolutionService.getResolutionById(101, adminUser, mockDb);
      assert.equal(adminDetail.submitted_by.email, 'alice@campus.edu', 'Admin detail must include submitter email');
    });
  });

  // =========================================================================
  // 6. Task 8.2B.2 Application-Level Verification Transaction Rollback Audit
  // =========================================================================
  describe('6. Task 8.2B.2 Application-Level Rollback & Injected Failure Tests', () => {
    const mockComplaint = {
      id: 1,
      complaint_code: 'CMP-2026-0001',
      student_id: 50,
      department_id: 2,
      status: 'awaiting_verification'
    };

    const mockResolution = {
      id: 101,
      complaint_id: 1,
      status: 'submitted',
      submitted_by: 10
    };

    test('38. Acceptance rollback: failure injected after UPDATE resolutions triggers service rollback and releases connection', async () => {
      let rollbackCalled = false;
      let releasedCalled = false;
      let writeOccurred = false;

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { rollbackCalled = true; },
        release: () => { releasedCalled = true; },
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) return [[mockResolution]];
          if (sql.includes('FROM complaints')) return [[mockComplaint]];
          if (sql.includes('UPDATE resolutions')) {
            writeOccurred = true;
            return [{ affectedRows: 1 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      process.env.NODE_ENV = 'test';

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'accepted' },
            studentOwner,
            '127.0.0.1',
            mockPool,
            {
              _testFailureHook: async ({ stage, decision }) => {
                assert.equal(stage, 'after_resolution_update');
                assert.equal(decision, 'accepted');
                throw new Error('TEST_HOOK_ACCEPTANCE_FAILURE');
              }
            }
          ),
        /TEST_HOOK_ACCEPTANCE_FAILURE/
      );

      assert.equal(writeOccurred, true, 'Write occurred before failure hook');
      assert.equal(rollbackCalled, true, 'verifyResolution catch block must invoke connection.rollback()');
      assert.equal(releasedCalled, true, 'finally block must invoke connection.release()');
    });

    test('39. Dispute rollback: failure injected after UPDATE resolutions triggers service rollback and releases connection', async () => {
      let rollbackCalled = false;
      let releasedCalled = false;
      let writeOccurred = false;

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => { rollbackCalled = true; },
        release: () => { releasedCalled = true; },
        query: async (sql, params) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) return [[mockResolution]];
          if (sql.includes('FROM complaints')) return [[mockComplaint]];
          if (sql.includes('UPDATE resolutions')) {
            writeOccurred = true;
            return [{ affectedRows: 1 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      process.env.NODE_ENV = 'test';

      await assert.rejects(
        async () =>
          ResolutionService.verifyResolution(
            101,
            { decision: 'disputed', remarks: validDisputeRemarks },
            studentOwner,
            '127.0.0.1',
            mockPool,
            {
              _testFailureHook: async ({ stage, decision }) => {
                assert.equal(stage, 'after_resolution_update');
                assert.equal(decision, 'disputed');
                throw new Error('TEST_HOOK_DISPUTE_FAILURE');
              }
            }
          ),
        /TEST_HOOK_DISPUTE_FAILURE/
      );

      assert.equal(writeOccurred, true);
      assert.equal(rollbackCalled, true);
      assert.equal(releasedCalled, true);
    });

    test('40. ResolutionService.setTestFailureHook allows global test hook and can be cleared', async () => {
      process.env.NODE_ENV = 'test';
      let hookRan = false;

      ResolutionService.setTestFailureHook(({ stage }) => {
        hookRan = true;
        throw new Error('GLOBAL_TEST_HOOK_FAILURE');
      });

      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM resolution_verifications')) {
            return [[{ id: 500, resolution_id: 101, verified_by: 20, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
          }
          if (sql.includes('FROM resolutions')) return [[mockResolution]];
          if (sql.includes('FROM complaints')) return [[mockComplaint]];
          if (sql.includes('UPDATE resolutions')) return [{ affectedRows: 1 }];
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConn,
        query: async (sql, params) => mockConn.query(sql, params)
      };

      try {
        await assert.rejects(
          async () =>
            ResolutionService.verifyResolution(
              101,
              { decision: 'accepted' },
              studentOwner,
              '127.0.0.1',
              mockPool
            ),
          /GLOBAL_TEST_HOOK_FAILURE/
        );
        assert.equal(hookRan, true);
      } finally {
        ResolutionService.clearTestFailureHook();
      }

      assert.equal(ResolutionService._testFailureHook, null);
    });

    test('41. Failure injection is strictly disabled and rejected outside test environment', async () => {
      const originalEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      try {
        assert.throws(
          () => ResolutionService.setTestFailureHook(() => {}),
          /cannot be set outside test environment/
        );

        assert.equal(ResolutionService._testFailureHook, null);

        // Verify options._testFailureHook is ignored when NODE_ENV === 'production'
        let hookExecuted = false;
        const mockConn = {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            if (sql.includes('FROM resolutions')) return [[mockResolution]];
            if (sql.includes('FROM complaints')) return [[mockComplaint]];
            if (sql.includes('UPDATE resolutions')) return [{ affectedRows: 1 }];
            if (sql.includes('INSERT INTO resolution_verifications')) return [{ insertId: 701 }];
            if (sql.includes('UPDATE complaints')) return [{ affectedRows: 1 }];
            if (sql.includes('INSERT INTO complaint_status_history')) return [{ insertId: 801 }];
            if (sql.includes('INSERT INTO audit_logs')) return [{ insertId: 901 }];
            return [[]];
          }
        };

        const mockPool = {
          getConnection: async () => mockConn,
          query: async (sql, params) => mockConn.query(sql, params)
        };

        const result = await ResolutionService.verifyResolution(
          101,
          { decision: 'accepted' },
          studentOwner,
          '127.0.0.1',
          mockPool,
          {
            _testFailureHook: () => {
              hookExecuted = true;
              throw new Error('SHOULD_NOT_RUN_IN_PROD');
            }
          }
        );

        assert.equal(hookExecuted, false, 'Failure hook must never run when NODE_ENV is production');
        assert.equal(result.decision, 'accepted');
      } finally {
        process.env.NODE_ENV = originalEnv;
      }
    });
  });
});
