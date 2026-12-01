import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  ExtensionService,
  formatToMysqlDateTime
} from '../src/services/extension.service.js';
import {
  requestExtensionSchema,
  approveExtensionSchema,
  rejectExtensionSchema
} from '../src/utils/extension-validation.js';

describe('Deadline Extension Service Tests (Database-Mocked)', () => {
  const baseNow = Date.now();
  const currentDeadlineIso = new Date(baseNow + 3 * 24 * 60 * 60 * 1000).toISOString();
  const laterDeadlineIso = new Date(baseNow + 7 * 24 * 60 * 60 * 1000).toISOString();
  const earlierDeadlineIso = new Date(baseNow + 1 * 24 * 60 * 60 * 1000).toISOString();
  const pastDeadlineIso = new Date(baseNow - 24 * 60 * 60 * 1000).toISOString();

  const staffUser = { id: 10, role: 'Staff', department_id: 2 };
  const otherStaffUser = { id: 11, role: 'Staff', department_id: 2 };
  const studentUser = { id: 50, role: 'Student', department_id: 2 };
  const hodUser = { id: 20, role: 'Department Head', department_id: 2 };
  const crossDeptHodUser = { id: 21, role: 'Department Head', department_id: 9 };
  const adminUser = { id: 1, role: 'Administrator', department_id: null };

  // Helper to construct a mock database pool & transaction connection
  function createMockDb({
    commitments = [],
    pendingExtensions = [],
    extensions = [],
    insertId = 101,
    queryHook = null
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

        if (queryHook) {
          const hooked = await queryHook(sql, params);
          if (hooked !== undefined) return hooked;
        }

        if (sql.includes('FROM commitments cm') && sql.includes('FOR UPDATE')) {
          return [commitments];
        }
        if (sql.includes('FROM deadline_extensions') && sql.includes("approval_status = 'pending'") && sql.includes('FOR UPDATE')) {
          return [pendingExtensions];
        }
        if (sql.includes('FROM deadline_extensions') && sql.includes('WHERE id = ?') && sql.includes('FOR UPDATE')) {
          return [extensions];
        }
        if (sql.includes('INSERT INTO deadline_extensions')) {
          return [{ insertId }];
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          return [{ insertId: 999 }];
        }
        if (sql.includes('UPDATE deadline_extensions') || sql.includes('UPDATE commitments')) {
          return [{ affectedRows: 1 }];
        }
        return [[]];
      }
    };

    const mockPool = {
      getConnection: async () => mockConnection,
      query: async (sql, params) => {
        executedQueries.push({ sql, params });
        if (sql.includes('FROM commitments cm')) {
          return [commitments];
        }
        if (sql.includes('FROM deadline_extensions de')) {
          return [extensions];
        }
        return [[]];
      }
    };

    return {
      mockPool,
      mockConnection,
      executedQueries,
      getTxState: () => ({ txBegun, txCommitted, txRolledBack })
    };
  }

  describe('Validation Schemas', () => {
    test('requestExtensionSchema accepts valid payload', () => {
      const parsed = requestExtensionSchema.parse({
        requested_deadline: laterDeadlineIso,
        reason: 'Awaiting specialized replacement parts from vendor'
      });
      assert.equal(parsed.reason, 'Awaiting specialized replacement parts from vendor');
      assert.equal(parsed.requested_deadline, laterDeadlineIso);
    });

    test('requestExtensionSchema rejects past deadline', () => {
      assert.throws(
        () =>
          requestExtensionSchema.parse({
            requested_deadline: pastDeadlineIso,
            reason: 'Valid reason with enough characters'
          }),
        /future date and time/
      );
    });

    test('requestExtensionSchema rejects reason shorter than 10 characters', () => {
      assert.throws(
        () =>
          requestExtensionSchema.parse({
            requested_deadline: laterDeadlineIso,
            reason: 'Short'
          }),
        /at least 10 non-whitespace characters/
      );
    });

    test('approveExtensionSchema accepts optional remarks or approval_remarks', () => {
      const withRemarks = approveExtensionSchema.parse({ remarks: 'Approved as discussed' });
      assert.equal(withRemarks.remarks, 'Approved as discussed');

      const withApprovalRemarks = approveExtensionSchema.parse({
        approval_remarks: 'Approved with note'
      });
      assert.equal(withApprovalRemarks.remarks, 'Approved with note');

      const empty = approveExtensionSchema.parse({});
      assert.equal(empty.remarks, null);
    });

    test('rejectExtensionSchema requires meaningful remarks (at least 5 characters)', () => {
      assert.throws(() => rejectExtensionSchema.parse({}), /meaningful remarks/);
      assert.throws(() => rejectExtensionSchema.parse({ remarks: 'No' }), /at least 5/);

      const parsed = rejectExtensionSchema.parse({ remarks: 'Insufficient justification provided' });
      assert.equal(parsed.remarks, 'Insufficient justification provided');
    });
  });

  describe('Extension Request Submission (ExtensionService.requestExtension)', () => {
    const activeCommitment = {
      id: 100,
      complaint_id: 50,
      responsible_user_id: 10,
      responsible_department_id: 2,
      original_deadline: formatToMysqlDateTime(currentDeadlineIso),
      current_deadline: formatToMysqlDateTime(currentDeadlineIso),
      status: 'active',
      complaint_department_id: 2
    };

    test('1. successfully submits extension request by assigned staff', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        commitments: [activeCommitment],
        pendingExtensions: []
      });

      const result = await ExtensionService.requestExtension(
        100,
        {
          requested_deadline: laterDeadlineIso,
          reason: 'Severe weather delayed outdoor electrical cabling'
        },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.id, 101);
      assert.equal(result.commitment_id, 100);
      assert.equal(result.requested_by, 10);
      assert.equal(result.approval_status, 'pending');
      assert.equal(result.previous_deadline, activeCommitment.current_deadline);
      assert.equal(result.requested_deadline, formatToMysqlDateTime(laterDeadlineIso));

      const tx = getTxState();
      assert.equal(tx.txBegun, true);
      assert.equal(tx.txCommitted, true);
      assert.equal(tx.txRolledBack, false);

      const hasAudit = executedQueries.some(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_requested'
      );
      assert.equal(hasAudit, true, 'Must record extension_requested in audit_logs');
    });

    test('2. rejects request submitted by non-Staff role with 403 Forbidden', async () => {
      const { mockPool } = createMockDb();
      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            studentUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('Only Staff members')
      );
    });

    test('3. rejects request submitted by Staff member not assigned to commitment with 403', async () => {
      const { mockPool } = createMockDb({ commitments: [activeCommitment] });
      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            otherStaffUser, // id 11 !== responsible_user_id 10
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('assigned to you')
      );
    });

    test('4. rejects request for non-existent commitment with 404 Not Found', async () => {
      const { mockPool } = createMockDb({ commitments: [] });
      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            999,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 404
      );
    });

    test('5. rejects request for fulfilled or cancelled commitment with 400 Bad Request', async () => {
      const fulfilledCommitment = { ...activeCommitment, status: 'fulfilled' };
      const { mockPool: pool1 } = createMockDb({ commitments: [fulfilledCommitment] });

      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            pool1
          );
        },
        (err) => err.status === 400 && err.message.includes('fulfilled')
      );

      const cancelledCommitment = { ...activeCommitment, status: 'cancelled' };
      const { mockPool: pool2 } = createMockDb({ commitments: [cancelledCommitment] });

      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            pool2
          );
        },
        (err) => err.status === 400 && err.message.includes('cancelled')
      );
    });

    test('6. rejects requested deadline earlier than or equal to current deadline with 400', async () => {
      const { mockPool } = createMockDb({ commitments: [activeCommitment] });

      // earlier than current_deadline
      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: earlierDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 400 && err.message.includes('later than the current deadline')
      );

      // equal to current_deadline
      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: currentDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 400 && err.message.includes('later than the current deadline')
      );
    });

    test('7. rejects duplicate request when an active request is already pending review with 409 Conflict', async () => {
      const existingPending = [{ id: 88, commitment_id: 100, approval_status: 'pending' }];
      const { mockPool, getTxState } = createMockDb({
        commitments: [activeCommitment],
        pendingExtensions: existingPending
      });

      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Second request while first is pending' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 409 && err.message.includes('already pending review')
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true, 'Transaction must roll back on conflict');
    });

    test('8. rolls back transaction when database insertion fails', async () => {
      const { mockPool, getTxState } = createMockDb({
        commitments: [activeCommitment],
        pendingExtensions: [],
        queryHook: async (sql) => {
          if (sql.includes('INSERT INTO deadline_extensions')) {
            throw new Error('Database disk write failure');
          }
        }
      });

      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason exceeding ten characters' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        /Database disk write failure/
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);
      assert.equal(tx.txCommitted, false);
    });
  });

  describe('Extension Approval (ExtensionService.approveExtension)', () => {
    const pendingExtension = {
      id: 201,
      commitment_id: 100,
      previous_deadline: formatToMysqlDateTime(currentDeadlineIso),
      requested_deadline: formatToMysqlDateTime(laterDeadlineIso),
      reason: 'Delay in materials delivery',
      requested_by: 10, // staffUser.id
      approved_by: null,
      approval_status: 'pending',
      approval_remarks: null
    };

    const targetCommitment = {
      id: 100,
      original_deadline: formatToMysqlDateTime(currentDeadlineIso),
      current_deadline: formatToMysqlDateTime(currentDeadlineIso),
      status: 'active',
      responsible_user_id: 10,
      responsible_department_id: 2,
      complaint_department_id: 2
    };

    test('9. HOD successfully approves extension within department; updates current_deadline', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment]
      });

      const result = await ExtensionService.approveExtension(
        201,
        { remarks: 'Approved due to supply chain disruption' },
        hodUser, // department_id: 2
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.id, 201);
      assert.equal(result.approval_status, 'approved');
      assert.equal(result.approved_by, hodUser.id);
      assert.equal(result.current_deadline, formatToMysqlDateTime(laterDeadlineIso));
      assert.equal(result.original_deadline, formatToMysqlDateTime(currentDeadlineIso));

      // Assert commitments.current_deadline update query was issued
      const updateCommitmentQuery = executedQueries.find(
        (q) => q.sql.includes('UPDATE commitments') && q.sql.includes('SET current_deadline = ?')
      );
      assert.ok(updateCommitmentQuery, 'Must update current_deadline on commitments');
      assert.equal(updateCommitmentQuery.params[0], formatToMysqlDateTime(laterDeadlineIso));
      assert.equal(updateCommitmentQuery.params[1], 100);

      // Assert commitments.original_deadline was NOT modified
      const touchesOriginal = executedQueries.some((q) =>
        q.sql.toLowerCase().includes('original_deadline =')
      );
      assert.equal(touchesOriginal, false, 'original_deadline must never be modified');

      // Assert audit log was recorded
      const hasAudit = executedQueries.some(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_approved'
      );
      assert.equal(hasAudit, true);

      const tx = getTxState();
      assert.equal(tx.txCommitted, true);
    });

    test('10. Administrator successfully approves extension across departments', async () => {
      const { mockPool } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment]
      });

      const result = await ExtensionService.approveExtension(
        201,
        { remarks: 'Admin override approval' },
        adminUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.approval_status, 'approved');
      assert.equal(result.approved_by, adminUser.id);
      assert.equal(result.current_deadline, formatToMysqlDateTime(laterDeadlineIso));
    });

    test('11. prevents requester from self-approving their own request (4-Eyes Principle)', async () => {
      // If the requester is staff member 10 attempting to approve
      const { mockPool, getTxState } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment]
      });

      await assert.rejects(
        async () => {
          // Even if user role was elevated or Staff
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Self approval attempt' },
            { id: 10, role: 'Administrator', department_id: null }, // same id as requested_by: 10
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('prohibited from approving their own')
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);
    });

    test('12. rejects Staff member attempting to approve extension with 403 Forbidden', async () => {
      const { mockPool } = createMockDb();
      await assert.rejects(
        async () => {
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Staff approval attempt' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('Department Heads and Administrators')
      );
    });

    test('13. enforces HOD department boundary - rejects HOD from another department with 403', async () => {
      const { mockPool, getTxState } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment] // department_id: 2
      });

      await assert.rejects(
        async () => {
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Cross dept approval' },
            crossDeptHodUser, // department_id: 9
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('within their department')
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);
    });

    test('14. rejects approving an already approved or rejected extension with 400 Bad Request', async () => {
      const alreadyApproved = { ...pendingExtension, approval_status: 'approved' };
      const { mockPool } = createMockDb({
        extensions: [alreadyApproved],
        commitments: [targetCommitment]
      });

      await assert.rejects(
        async () => {
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Second approval attempt' },
            adminUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 400 && err.message.includes('Only pending requests')
      );
    });

    test('15. rejects stale extension request when current_deadline no longer matches previous_deadline (409 Conflict)', async () => {
      // Suppose commitment deadline was previously modified out of band
      const modifiedCommitment = {
        ...targetCommitment,
        current_deadline: formatToMysqlDateTime(new Date(baseNow + 5 * 24 * 60 * 60 * 1000).toISOString())
      };

      const { mockPool, getTxState } = createMockDb({
        extensions: [pendingExtension], // previous_deadline is currentDeadlineIso (3 days)
        commitments: [modifiedCommitment] // current_deadline is 5 days
      });

      await assert.rejects(
        async () => {
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Approval of stale request' },
            adminUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 409 && err.message.includes('Stale extension request')
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);
    });
  });

  describe('Extension Rejection (ExtensionService.rejectExtension)', () => {
    const pendingExtension = {
      id: 202,
      commitment_id: 100,
      previous_deadline: formatToMysqlDateTime(currentDeadlineIso),
      requested_deadline: formatToMysqlDateTime(laterDeadlineIso),
      reason: 'Equipment shortage',
      requested_by: 10,
      approved_by: null,
      approval_status: 'pending',
      approval_remarks: null
    };

    const targetCommitment = {
      id: 100,
      original_deadline: formatToMysqlDateTime(currentDeadlineIso),
      current_deadline: formatToMysqlDateTime(currentDeadlineIso),
      status: 'active',
      responsible_user_id: 10,
      responsible_department_id: 2,
      complaint_department_id: 2
    };

    test('16. HOD successfully rejects extension with remarks; leaves deadlines strictly unchanged', async () => {
      const { mockPool, executedQueries, getTxState } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment]
      });

      const result = await ExtensionService.rejectExtension(
        202,
        { remarks: 'Rejected: Overdue tasks must not be extended without director signoff' },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.id, 202);
      assert.equal(result.approval_status, 'rejected');
      assert.equal(result.approved_by, hodUser.id);
      assert.equal(result.current_deadline, formatToMysqlDateTime(currentDeadlineIso));
      assert.equal(result.original_deadline, formatToMysqlDateTime(currentDeadlineIso));

      // Assert commitments table was NOT updated
      const updatedCommitment = executedQueries.some((q) => q.sql.includes('UPDATE commitments'));
      assert.equal(updatedCommitment, false, 'Rejection must never update commitments table');

      // Assert audit log was recorded
      const hasAudit = executedQueries.some(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_rejected'
      );
      assert.equal(hasAudit, true);

      const tx = getTxState();
      assert.equal(tx.txCommitted, true);
    });

    test('17. rejects rejection without meaningful remarks (< 5 non-whitespace chars)', async () => {
      const { mockPool } = createMockDb();
      await assert.rejects(
        async () => {
          await ExtensionService.rejectExtension(
            202,
            { remarks: 'No' }, // < 5 chars
            hodUser,
            '127.0.0.1',
            mockPool
          );
        },
        /at least 5/
      );
    });

    test('18. prevents requester from rejecting their own request', async () => {
      const { mockPool } = createMockDb({
        extensions: [pendingExtension],
        commitments: [targetCommitment]
      });

      await assert.rejects(
        async () => {
          await ExtensionService.rejectExtension(
            202,
            { remarks: 'Self rejection attempt' },
            { id: 10, role: 'Administrator', department_id: null },
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403 && err.message.includes('prohibited from reviewing their own')
      );
    });

    test('19. rejects non-HOD / non-Admin attempting to reject extension with 403', async () => {
      const { mockPool } = createMockDb();
      await assert.rejects(
        async () => {
          await ExtensionService.rejectExtension(
            202,
            { remarks: 'Unauthorized rejection attempt' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => err.status === 403
      );
    });
  });

  describe('Extension History Scoping (ExtensionService.getExtensionsForCommitment)', () => {
    const parentCommitment = {
      id: 100,
      responsible_user_id: 10,
      responsible_department_id: 2,
      student_id: 50,
      complaint_department_id: 2,
      complaint_assigned_to: 10
    };

    const extensionRows = [
      {
        id: 1,
        commitment_id: 100,
        previous_deadline: '2026-11-20 10:00:00',
        requested_deadline: '2026-11-27 10:00:00',
        reason: 'Initial delay',
        requested_by: 10,
        requested_by_name: 'Staff Member',
        approved_by: 20,
        approved_by_name: 'HOD User',
        approval_status: 'approved',
        approval_remarks: 'Approved',
        requested_at: '2026-11-19 14:00:00',
        reviewed_at: '2026-11-19 16:00:00'
      }
    ];

    test('20. Student can view extension history for their own complaint', async () => {
      const { mockPool } = createMockDb({
        commitments: [parentCommitment],
        extensions: extensionRows
      });

      const res = await ExtensionService.getExtensionsForCommitment(100, studentUser, mockPool);
      assert.equal(res.length, 1);
      assert.equal(res[0].id, 1);
      assert.equal(res[0].approval_status, 'approved');
    });

    test('21. rejects student attempting to view extensions for another student complaint with 404', async () => {
      const otherStudent = { id: 99, role: 'Student' };
      const { mockPool } = createMockDb({
        commitments: [parentCommitment],
        extensions: extensionRows
      });

      await assert.rejects(
        async () => {
          await ExtensionService.getExtensionsForCommitment(100, otherStudent, mockPool);
        },
        (err) => err.status === 404
      );
    });

    test('22. rejects unauthorized staff from viewing extensions for unassigned commitment with 403', async () => {
      const { mockPool } = createMockDb({
        commitments: [parentCommitment],
        extensions: extensionRows
      });

      await assert.rejects(
        async () => {
          await ExtensionService.getExtensionsForCommitment(100, otherStaffUser, mockPool);
        },
        (err) => err.status === 403
      );
    });

    test('23. rejects HOD viewing extensions for commitment outside their department with 403', async () => {
      const { mockPool } = createMockDb({
        commitments: [parentCommitment],
        extensions: extensionRows
      });

      await assert.rejects(
        async () => {
          await ExtensionService.getExtensionsForCommitment(100, crossDeptHodUser, mockPool);
        },
        (err) => err.status === 403
      );
    });

    test('24. Administrator can view extensions across all departments', async () => {
      const { mockPool } = createMockDb({
        commitments: [parentCommitment],
        extensions: extensionRows
      });

      const res = await ExtensionService.getExtensionsForCommitment(100, adminUser, mockPool);
      assert.equal(res.length, 1);
    });
  });

  describe('Concurrency & Row-Lock Serialization Tests', () => {
    // Factory for a concurrent in-memory database simulating InnoDB row-level locking
    function createConcurrentLockMockDb({ initialCommitments = [], initialExtensions = [] } = {}) {
      const commitmentsTable = JSON.parse(JSON.stringify(initialCommitments));
      const extensionsTable = JSON.parse(JSON.stringify(initialExtensions));
      const auditLogsTable = [];
      let autoExtensionId = 500;

      // Mutex locks map: resourceKey -> Promise queue
      const activeLocks = new Map();

      async function acquireLock(resourceKey) {
        while (activeLocks.has(resourceKey)) {
          await activeLocks.get(resourceKey);
        }
        let unlockResolver;
        const lockPromise = new Promise((resolve) => {
          unlockResolver = resolve;
        });
        activeLocks.set(resourceKey, lockPromise);
        return () => {
          activeLocks.delete(resourceKey);
          unlockResolver();
        };
      }

      const mockPool = {
        getConnection: async () => {
          const heldLocks = [];
          let isTx = false;

          return {
            beginTransaction: async () => {
              isTx = true;
            },
            commit: async () => {
              isTx = false;
              // Release all held locks in reverse order
              while (heldLocks.length > 0) {
                const releaseFn = heldLocks.pop();
                releaseFn();
              }
            },
            rollback: async () => {
              isTx = false;
              while (heldLocks.length > 0) {
                const releaseFn = heldLocks.pop();
                releaseFn();
              }
            },
            release: () => {
              while (heldLocks.length > 0) {
                const releaseFn = heldLocks.pop();
                releaseFn();
              }
            },
            query: async (sql, params) => {
              // 1. SELECT commitments FOR UPDATE (acquires lock on commitment row)
              if (sql.includes('FROM commitments cm') && sql.includes('FOR UPDATE')) {
                const commitmentId = params[0];
                const unlock = await acquireLock(`commitment:${commitmentId}`);
                heldLocks.push(unlock);

                const found = commitmentsTable.filter((c) => c.id === commitmentId);
                return [JSON.parse(JSON.stringify(found))];
              }

              // 2. SELECT deadline_extensions WHERE commitment_id = ? AND approval_status = 'pending' FOR UPDATE
              if (sql.includes('FROM deadline_extensions') && sql.includes("approval_status = 'pending'")) {
                const commitmentId = params[0];
                const pending = extensionsTable.filter(
                  (e) => e.commitment_id === commitmentId && e.approval_status === 'pending'
                );
                return [JSON.parse(JSON.stringify(pending))];
              }

              // 3. SELECT deadline_extensions WHERE id = ? FOR UPDATE (acquires lock on extension row)
              if (sql.includes('FROM deadline_extensions') && sql.includes('WHERE id = ?') && sql.includes('FOR UPDATE')) {
                const extensionId = params[0];
                const unlock = await acquireLock(`extension:${extensionId}`);
                heldLocks.push(unlock);

                const found = extensionsTable.filter((e) => e.id === extensionId);
                return [JSON.parse(JSON.stringify(found))];
              }

              // 4. INSERT INTO deadline_extensions
              if (sql.includes('INSERT INTO deadline_extensions')) {
                const [commitment_id, previous_deadline, requested_deadline, reason, requested_by] = params;
                const newId = ++autoExtensionId;
                const newRow = {
                  id: newId,
                  commitment_id,
                  previous_deadline,
                  requested_deadline,
                  reason,
                  requested_by,
                  approved_by: null,
                  approval_status: 'pending',
                  approval_remarks: null
                };
                extensionsTable.push(newRow);
                return [{ insertId: newId }];
              }

              // 5. UPDATE deadline_extensions
              if (sql.includes('UPDATE deadline_extensions')) {
                const [approved_by, approval_remarks, id] = params;
                const isApproved = sql.includes("'approved'");
                const target = extensionsTable.find((e) => e.id === id);
                if (target) {
                  target.approval_status = isApproved ? 'approved' : 'rejected';
                  target.approved_by = approved_by;
                  target.approval_remarks = approval_remarks;
                }
                return [{ affectedRows: 1 }];
              }

              // 6. UPDATE commitments
              if (sql.includes('UPDATE commitments')) {
                const [newCurrentDeadline, id] = params;
                const target = commitmentsTable.find((c) => c.id === id);
                if (target) {
                  target.current_deadline = newCurrentDeadline;
                }
                return [{ affectedRows: 1 }];
              }

              // 7. INSERT INTO audit_logs
              if (sql.includes('INSERT INTO audit_logs')) {
                auditLogsTable.push({ sql, params });
                return [{ insertId: 999 }];
              }

              return [[]];
            }
          };
        }
      };

      return {
        mockPool,
        commitmentsTable,
        extensionsTable,
        auditLogsTable
      };
    }

    test('25. Two simultaneous extension requests for the same commitment: exactly one succeeds and one fails with 409 Conflict', async () => {
      const activeCommitment = {
        id: 100,
        complaint_id: 50,
        responsible_user_id: 10,
        responsible_department_id: 2,
        original_deadline: formatToMysqlDateTime(currentDeadlineIso),
        current_deadline: formatToMysqlDateTime(currentDeadlineIso),
        status: 'active',
        complaint_department_id: 2
      };

      const { mockPool, extensionsTable, auditLogsTable } = createConcurrentLockMockDb({
        initialCommitments: [activeCommitment],
        initialExtensions: []
      });

      // Issue two simultaneous extension requests for the same commitment
      const [res1, res2] = await Promise.allSettled([
        ExtensionService.requestExtension(
          100,
          { requested_deadline: laterDeadlineIso, reason: 'First concurrent request' },
          staffUser,
          '127.0.0.1',
          mockPool
        ),
        ExtensionService.requestExtension(
          100,
          { requested_deadline: laterDeadlineIso, reason: 'Second concurrent request' },
          staffUser,
          '127.0.0.1',
          mockPool
        )
      ]);

      const fulfilledCount = [res1, res2].filter((r) => r.status === 'fulfilled').length;
      const rejectedCount = [res1, res2].filter((r) => r.status === 'rejected').length;

      assert.equal(fulfilledCount, 1, 'Exactly one concurrent request must succeed');
      assert.equal(rejectedCount, 1, 'Exactly one concurrent request must be rejected');

      const failedResult = [res1, res2].find((r) => r.status === 'rejected');
      assert.equal(failedResult.reason.status, 409);
      assert.match(failedResult.reason.message, /already pending review/);

      // Verify only 1 pending extension exists in database
      assert.equal(extensionsTable.length, 1);
      assert.equal(extensionsTable[0].approval_status, 'pending');

      // Verify exactly 1 audit log was recorded
      assert.equal(auditLogsTable.length, 1);
    });

    test('26. Two simultaneous reviews of the same extension: exactly one review succeeds and one fails with 400 Bad Request', async () => {
      const activeCommitment = {
        id: 100,
        complaint_id: 50,
        responsible_user_id: 10,
        responsible_department_id: 2,
        original_deadline: formatToMysqlDateTime(currentDeadlineIso),
        current_deadline: formatToMysqlDateTime(currentDeadlineIso),
        status: 'active',
        complaint_department_id: 2
      };

      const pendingExtension = {
        id: 301,
        commitment_id: 100,
        previous_deadline: formatToMysqlDateTime(currentDeadlineIso),
        requested_deadline: formatToMysqlDateTime(laterDeadlineIso),
        reason: 'Equipment delayed',
        requested_by: 10,
        approved_by: null,
        approval_status: 'pending',
        approval_remarks: null
      };

      const { mockPool, extensionsTable, commitmentsTable } = createConcurrentLockMockDb({
        initialCommitments: [activeCommitment],
        initialExtensions: [pendingExtension]
      });

      // Both HOD and Admin concurrently attempt to approve the same pending extension
      const [res1, res2] = await Promise.allSettled([
        ExtensionService.approveExtension(
          301,
          { remarks: 'HOD approval' },
          hodUser,
          '127.0.0.1',
          mockPool
        ),
        ExtensionService.approveExtension(
          301,
          { remarks: 'Admin concurrent approval' },
          adminUser,
          '127.0.0.1',
          mockPool
        )
      ]);

      const fulfilledCount = [res1, res2].filter((r) => r.status === 'fulfilled').length;
      const rejectedCount = [res1, res2].filter((r) => r.status === 'rejected').length;

      assert.equal(fulfilledCount, 1, 'Exactly one concurrent review must succeed');
      assert.equal(rejectedCount, 1, 'Exactly one concurrent review must fail');

      const failedResult = [res1, res2].find((r) => r.status === 'rejected');
      assert.equal(failedResult.reason.status, 400);
      assert.match(failedResult.reason.message, /Only pending requests can be approved/);

      // Verify extension is approved and commitment current_deadline updated once
      assert.equal(extensionsTable[0].approval_status, 'approved');
      assert.equal(commitmentsTable[0].current_deadline, formatToMysqlDateTime(laterDeadlineIso));
      assert.equal(commitmentsTable[0].original_deadline, formatToMysqlDateTime(currentDeadlineIso));
    });
  });

  describe('Audit Logging Verification & Transaction Fail-Safe Tests', () => {
    const activeCommitment = {
      id: 100,
      complaint_id: 50,
      responsible_user_id: 10,
      responsible_department_id: 2,
      original_deadline: formatToMysqlDateTime(currentDeadlineIso),
      current_deadline: formatToMysqlDateTime(currentDeadlineIso),
      status: 'active',
      complaint_department_id: 2
    };

    const pendingExtension = {
      id: 201,
      commitment_id: 100,
      previous_deadline: formatToMysqlDateTime(currentDeadlineIso),
      requested_deadline: formatToMysqlDateTime(laterDeadlineIso),
      reason: 'Delay in materials delivery',
      requested_by: 10,
      approved_by: null,
      approval_status: 'pending',
      approval_remarks: null
    };

    test('27. extension_requested audit log contains correct actor, entity, and state diff values', async () => {
      const { mockPool, executedQueries } = createMockDb({
        commitments: [activeCommitment],
        pendingExtensions: []
      });

      await ExtensionService.requestExtension(
        100,
        { requested_deadline: laterDeadlineIso, reason: 'Material supply chain delay' },
        staffUser,
        '192.168.1.50',
        mockPool
      );

      const auditQuery = executedQueries.find(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_requested'
      );
      assert.ok(auditQuery, 'extension_requested audit log must be recorded');

      const [actorUserId, entityType, entityId, action, oldValuesJson, newValuesJson, ipAddress] =
        auditQuery.params;

      assert.equal(actorUserId, staffUser.id);
      assert.equal(entityType, 'deadline_extension');
      assert.equal(action, 'extension_requested');
      assert.equal(oldValuesJson, null);
      assert.equal(ipAddress, '192.168.1.50');

      const newValues = JSON.parse(newValuesJson);
      assert.equal(newValues.commitment_id, 100);
      assert.equal(newValues.previous_deadline, activeCommitment.current_deadline);
      assert.equal(newValues.requested_deadline, formatToMysqlDateTime(laterDeadlineIso));
      assert.equal(newValues.reason, 'Material supply chain delay');
      assert.equal(newValues.approval_status, 'pending');
    });

    test('28. extension_approved audit log contains reviewer, previous deadline, new deadline, and remarks', async () => {
      const { mockPool, executedQueries } = createMockDb({
        extensions: [pendingExtension],
        commitments: [activeCommitment]
      });

      await ExtensionService.approveExtension(
        201,
        { remarks: 'Approved by department head' },
        hodUser,
        '10.0.0.1',
        mockPool
      );

      const auditQuery = executedQueries.find(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_approved'
      );
      assert.ok(auditQuery, 'extension_approved audit log must be recorded');

      const [actorUserId, entityType, entityId, action, oldValuesJson, newValuesJson, ipAddress] =
        auditQuery.params;

      assert.equal(actorUserId, hodUser.id);
      assert.equal(entityType, 'deadline_extension');
      assert.equal(entityId, 201);
      assert.equal(action, 'extension_approved');
      assert.equal(ipAddress, '10.0.0.1');

      const oldValues = JSON.parse(oldValuesJson);
      assert.equal(oldValues.approval_status, 'pending');
      assert.equal(oldValues.current_deadline, formatToMysqlDateTime(currentDeadlineIso));

      const newValues = JSON.parse(newValuesJson);
      assert.equal(newValues.approval_status, 'approved');
      assert.equal(newValues.approved_by, hodUser.id);
      assert.equal(newValues.approval_remarks, 'Approved by department head');
      assert.equal(newValues.current_deadline, formatToMysqlDateTime(laterDeadlineIso));
      assert.equal(newValues.original_deadline, formatToMysqlDateTime(currentDeadlineIso));
    });

    test('29. extension_rejected audit log contains reviewer and mandatory remarks', async () => {
      const { mockPool, executedQueries } = createMockDb({
        extensions: [pendingExtension],
        commitments: [activeCommitment]
      });

      await ExtensionService.rejectExtension(
        201,
        { remarks: 'Rejected: No spare parts shortage confirmed' },
        adminUser,
        '10.0.0.2',
        mockPool
      );

      const auditQuery = executedQueries.find(
        (q) => q.sql.includes('INSERT INTO audit_logs') && q.params[3] === 'extension_rejected'
      );
      assert.ok(auditQuery, 'extension_rejected audit log must be recorded');

      const [actorUserId, entityType, entityId, action, oldValuesJson, newValuesJson, ipAddress] =
        auditQuery.params;

      assert.equal(actorUserId, adminUser.id);
      assert.equal(action, 'extension_rejected');
      assert.equal(ipAddress, '10.0.0.2');

      const oldValues = JSON.parse(oldValuesJson);
      assert.equal(oldValues.approval_status, 'pending');

      const newValues = JSON.parse(newValuesJson);
      assert.equal(newValues.approval_status, 'rejected');
      assert.equal(newValues.approved_by, adminUser.id);
      assert.equal(newValues.approval_remarks, 'Rejected: No spare parts shortage confirmed');
    });

    test('30. audit logging failure triggers transaction rollback and propagates error', async () => {
      const { mockPool, getTxState } = createMockDb({
        extensions: [pendingExtension],
        commitments: [activeCommitment],
        queryHook: async (sql) => {
          if (sql.includes('INSERT INTO audit_logs')) {
            throw new Error('Audit table storage failure');
          }
        }
      });

      await assert.rejects(
        async () => {
          await ExtensionService.approveExtension(
            201,
            { remarks: 'Will fail at audit step' },
            hodUser,
            '127.0.0.1',
            mockPool
          );
        },
        /Audit table storage failure/
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true, 'Transaction must roll back when audit logging fails');
      assert.equal(tx.txCommitted, false);
    });

    test('31. rollback failure does not mask original error and releases connection in finally', async () => {
      let connectionReleased = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {
          throw new Error('Fatal socket failure during rollback');
        },
        release: () => {
          connectionReleased = true;
        },
        query: async (sql) => {
          if (sql.includes('FROM commitments cm')) {
            return [[activeCommitment]];
          }
          if (sql.includes('INSERT INTO deadline_extensions')) {
            throw new Error('Unique constraint violation in database');
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConnection
      };

      await assert.rejects(
        async () => {
          await ExtensionService.requestExtension(
            100,
            { requested_deadline: laterDeadlineIso, reason: 'Valid reason with enough length' },
            staffUser,
            '127.0.0.1',
            mockPool
          );
        },
        (err) => {
          // Must propagate the original error, NOT the rollback error
          return err.message === 'Unique constraint violation in database';
        }
      );

      assert.equal(connectionReleased, true, 'Connection must be released in finally');
    });
  });
});
