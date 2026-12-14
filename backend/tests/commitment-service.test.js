import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  CommitmentService,
  formatToMysqlDateTime,
  ALLOWED_COMMITMENT_TRANSITIONS
} from '../src/services/commitment.service.js';
import {
  createCommitmentSchema,
  updateCommitmentStatusSchema
} from '../src/utils/commitment-validation.js';

describe('Commitment & Deadline Management Module Tests (Database-Mocked)', () => {
  const futureIsoDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const pastIsoDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  describe('Zod Validation Schemas', () => {
    test('1. accepts valid commitment creation payload with required_action', () => {
      const parsed = createCommitmentSchema.parse({
        required_action: 'Replace faulty circuit breaker in main switchboard',
        expected_outcome: 'Power restored with full load stability in Block A',
        deadline: futureIsoDate
      });
      assert.equal(parsed.required_action, 'Replace faulty circuit breaker in main switchboard');
      assert.equal(parsed.expected_outcome, 'Power restored with full load stability in Block A');
    });

    test('1a. accepts valid commitment creation payload with action_statement alias', () => {
      const parsed = createCommitmentSchema.parse({
        action_statement: 'Inspect water pipeline joints and fix pressure valve',
        expected_outcome: 'Water supply uninterrupted in campus hostel 3',
        deadline: futureIsoDate,
        responsible_user_id: 15
      });
      assert.equal(parsed.required_action, 'Inspect water pipeline joints and fix pressure valve');
      assert.equal(parsed.responsible_user_id, 15);
    });

    test('7. rejects past deadline', () => {
      const result = createCommitmentSchema.safeParse({
        required_action: 'Fix server rack wiring',
        expected_outcome: 'LAN connectivity restored',
        deadline: pastIsoDate
      });
      assert.equal(result.success, false);
      const issues = result.error.issues;
      assert.ok(issues.some((e) => e.message.includes('future date')));
    });

    test('7a. rejects malformed deadline date string', () => {
      const result = createCommitmentSchema.safeParse({
        required_action: 'Fix server rack wiring',
        expected_outcome: 'LAN connectivity restored',
        deadline: 'not-a-valid-date'
      });
      assert.equal(result.success, false);
      const issues = result.error.issues;
      assert.ok(issues.some((e) => e.message.includes('valid ISO 8601')));
    });

    test('8. rejects missing action statement or short length', () => {
      const resultMissing = createCommitmentSchema.safeParse({
        expected_outcome: 'Valid expected outcome text',
        deadline: futureIsoDate
      });
      assert.equal(resultMissing.success, false);
      assert.ok(resultMissing.error.issues.some((e) => e.message.includes('Action statement')));

      const resultShort = createCommitmentSchema.safeParse({
        required_action: 'Fix',
        expected_outcome: 'Valid expected outcome text',
        deadline: futureIsoDate
      });
      assert.equal(resultShort.success, false);
      assert.ok(resultShort.error.issues.some((e) => e.message.includes('at least 5 characters')));
    });

    test('8a. rejects missing expected outcome or short length', () => {
      const result = createCommitmentSchema.safeParse({
        required_action: 'Valid action statement text',
        deadline: futureIsoDate
      });
      assert.equal(result.success, false);
      assert.ok(result.error.issues.some((e) => e.path.includes('expected_outcome')));
    });

    test('11a. accepts valid commitment status transitions in updateCommitmentStatusSchema', () => {
      const parsed = updateCommitmentStatusSchema.parse({ status: 'fulfilled' });
      assert.equal(parsed.status, 'fulfilled');
    });

    test('11b. rejects invalid status enum values', () => {
      const result = updateCommitmentStatusSchema.safeParse({ status: 'completed' });
      assert.equal(result.success, false);
      assert.ok(result.error.issues.some((e) => e.path.includes('status')));
    });
  });

  describe('Commitment Creation Service (CommitmentService.createCommitment)', () => {
    test('1. successful commitment creation by assigned staff', async () => {
      let txBegun = false;
      let txCommitted = false;
      const queries = [];

      const mockConnection = {
        beginTransaction: async () => {
          txBegun = true;
        },
        commit: async () => {
          txCommitted = true;
        },
        rollback: async () => {},
        release: () => {},
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM complaints')) {
            return [
              [
                {
                  id: 101,
                  student_id: 5,
                  department_id: 2,
                  current_assigned_to: 12,
                  status: 'in_progress'
                }
              ]
            ];
          }
          if (sql.includes('FROM users u')) {
            return [
              [
                {
                  id: 12,
                  full_name: 'Staff John',
                  email: 'john@campus.edu',
                  department_id: 2,
                  is_active: 1,
                  role_name: 'Staff'
                }
              ]
            ];
          }
          if (sql.includes('INSERT INTO commitments')) {
            return [{ insertId: 88 }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 900 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConnection
      };

      const staffUser = { id: 12, role: 'Staff', department_id: 2 };
      const commitmentData = {
        required_action: 'Replace capacitor on lab AC unit',
        expected_outcome: 'Lab temperature normalized to 22 degrees',
        deadline: futureIsoDate
      };

      const result = await CommitmentService.createCommitment(
        101,
        commitmentData,
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(txBegun, true);
      assert.equal(txCommitted, true);
      assert.equal(result.id, 88);
      assert.equal(result.complaint_id, 101);
      assert.equal(result.responsible_user_id, 12);
      assert.equal(result.status, 'active');
      // 9. Original deadline equals current deadline upon creation
      assert.equal(result.original_deadline, result.current_deadline);

      // 12. Check audit log query
      const auditQuery = queries.find((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.ok(auditQuery, 'Audit log must be created inside transaction');
      assert.equal(auditQuery.params[1], 'commitment');
      assert.equal(auditQuery.params[2], 88);
      assert.equal(auditQuery.params[3], 'commitment_created');
    });

    test('2. rejects missing complaint with 404', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[]]; // Not found
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 12, role: 'Staff', department_id: 2 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            9999,
            {
              required_action: 'Perform maintenance check',
              expected_outcome: 'Report filed',
              deadline: futureIsoDate
            },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 404 && err.message.includes('Complaint not found')
      );
    });

    test('2a. rejects creating commitment for closed or rejected complaint with 400', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 101, status: 'closed', current_assigned_to: 12 }]];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 12, role: 'Staff', department_id: 2 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Perform maintenance check',
              expected_outcome: 'Report filed',
              deadline: futureIsoDate
            },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) =>
          err.status === 400 && err.message.includes('Cannot create commitment for a closed or rejected')
      );
    });

    test('3. rejects unauthorized staff member not assigned to complaint with 403', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [
              [
                {
                  id: 101,
                  status: 'in_progress',
                  current_assigned_to: 99 // Assigned to staff 99, not 12
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const unassignedStaff = { id: 12, role: 'Staff', department_id: 2 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Fix wiring',
              expected_outcome: 'Wiring fixed',
              deadline: futureIsoDate
            },
            unassignedStaff,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('actively assigned to them')
      );
    });

    test('4. rejects student attempting to create a commitment with 403', async () => {
      const studentUser = { id: 5, role: 'Student' };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Self promise',
              expected_outcome: 'Fixed',
              deadline: futureIsoDate
            },
            studentUser
          ),
        (err) => err.status === 403 && err.message.includes('Students cannot create commitments')
      );
    });

    test('5. enforces HOD department boundary - rejects complaint from another department', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [
              [
                {
                  id: 101,
                  department_id: 3, // Department 3
                  current_assigned_to: 15,
                  status: 'assigned'
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const hodUser = { id: 30, role: 'Department Head', department_id: 1 }; // Department 1

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Repair lab table',
              expected_outcome: 'Table restored',
              deadline: futureIsoDate
            },
            hodUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('in their own department')
      );
    });

    test('5a. enforces HOD department boundary - rejects staff from another department', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [
              [
                {
                  id: 101,
                  department_id: 1,
                  current_assigned_to: 15,
                  status: 'assigned'
                }
              ]
            ];
          }
          if (sql.includes('FROM users u')) {
            return [
              [
                {
                  id: 15,
                  full_name: 'Other Dept Staff',
                  email: 'other@campus.edu',
                  department_id: 4, // Belongs to dept 4, not HOD's dept 1
                  is_active: 1,
                  role_name: 'Staff'
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const hodUser = { id: 30, role: 'Department Head', department_id: 1 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Repair lab table',
              expected_outcome: 'Table restored',
              deadline: futureIsoDate,
              responsible_user_id: 15
            },
            hodUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('staff within their department')
      );
    });

    test('6. allows Administrator to create commitment across departments', async () => {
      let txCommitted = false;
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {
          txCommitted = true;
        },
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [
              [
                {
                  id: 202,
                  department_id: 5,
                  current_assigned_to: 18,
                  status: 'assigned'
                }
              ]
            ];
          }
          if (sql.includes('FROM users u')) {
            return [
              [
                {
                  id: 18,
                  department_id: 5,
                  is_active: 1,
                  role_name: 'Staff'
                }
              ]
            ];
          }
          if (sql.includes('INSERT INTO commitments')) {
            return [{ insertId: 99 }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 901 }];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const adminUser = { id: 1, role: 'Administrator' };

      const result = await CommitmentService.createCommitment(
        202,
        {
          required_action: 'Administrative safety overhaul',
          expected_outcome: 'Campus safety certified',
          deadline: futureIsoDate,
          responsible_user_id: 18
        },
        adminUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(txCommitted, true);
      assert.equal(result.id, 99);
      assert.equal(result.responsible_user_id, 18);
    });

    test('13. rolls back transaction when database insertion fails', async () => {
      let txRolledBack = false;
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {
          txRolledBack = true;
        },
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 101, department_id: 2, current_assigned_to: 12, status: 'assigned' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 12, department_id: 2, is_active: 1, role_name: 'Staff' }]];
          }
          if (sql.includes('INSERT INTO commitments')) {
            throw new Error('Database deadlocked or connection dropped');
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 12, role: 'Staff', department_id: 2 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Fix wiring',
              expected_outcome: 'Wiring fixed',
              deadline: futureIsoDate
            },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.message.includes('deadlocked')
      );

      assert.equal(txRolledBack, true, 'Transaction must be rolled back on error');
    });

    test('14. rejects commitment creation if responsible staff member is inactive', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 101, department_id: 2, current_assigned_to: 12, status: 'assigned' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 12, department_id: 2, is_active: 0, role_name: 'Staff' }]]; // Inactive staff
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 12, role: 'Staff', department_id: 2 };

      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Fix wiring',
              expected_outcome: 'Wiring fixed',
              deadline: futureIsoDate
            },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('inactive staff member')
      );
    });
  });

  describe('Commitment Retrieval & Access Scoping (getCommitmentsForComplaint & getCommitmentById)', () => {
    test('10. student can retrieve commitments for their own complaint', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 50, student_id: 10, department_id: 1, current_assigned_to: 14 }]];
          }
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 1,
                  complaint_id: 50,
                  required_action: 'Replace door lock',
                  status: 'active'
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const studentUser = { id: 10, role: 'Student' };
      const result = await CommitmentService.getCommitmentsForComplaint(50, studentUser, mockPool);
      assert.equal(result.length, 1);
      assert.equal(result[0].id, 1);
    });

    test('10a. rejects student attempting to view commitments of another student complaint with 404', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 50, student_id: 99, department_id: 1, current_assigned_to: 14 }]];
          }
          return [[]];
        }
      };

      const studentUser = { id: 10, role: 'Student' };
      await assert.rejects(
        async () => CommitmentService.getCommitmentsForComplaint(50, studentUser, mockPool),
        (err) => err.status === 404 && err.message.includes('Complaint not found')
      );
    });

    test('10b. rejects staff viewing commitments for unassigned complaint with 403', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 50, student_id: 1, department_id: 1, current_assigned_to: 88 }]];
          }
          return [[]];
        }
      };

      const staffUser = { id: 12, role: 'Staff' };
      await assert.rejects(
        async () => CommitmentService.getCommitmentsForComplaint(50, staffUser, mockPool),
        (err) => err.status === 403 && err.message.includes('not assigned to this complaint')
      );
    });

    test('10c. rejects HOD viewing commitments outside their department with 403', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints')) {
            return [[{ id: 50, student_id: 1, department_id: 9, current_assigned_to: 14 }]];
          }
          return [[]];
        }
      };

      const hodUser = { id: 25, role: 'Department Head', department_id: 1 };
      await assert.rejects(
        async () => CommitmentService.getCommitmentsForComplaint(50, hodUser, mockPool),
        (err) => err.status === 403 && err.message.includes('belongs to another department')
      );
    });

    test('10d. getCommitmentById scopes correctly and sanitizes internal query fields', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 12,
                  complaint_id: 50,
                  responsible_user_id: 14,
                  responsible_user_name: 'Staff Sarah',
                  responsible_department_id: 2,
                  responsible_department_name: 'Electrical',
                  required_action: 'Rewire switchboard',
                  expected_outcome: 'Functional power supply',
                  original_deadline: '2026-12-01 10:00:00',
                  current_deadline: '2026-12-01 10:00:00',
                  status: 'active',
                  student_id: 7,
                  complaint_department_id: 2,
                  complaint_assigned_to: 14
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const staffUser = { id: 14, role: 'Staff', department_id: 2 };
      const detail = await CommitmentService.getCommitmentById(12, staffUser, mockPool);
      assert.equal(detail.id, 12);
      assert.equal(detail.required_action, 'Rewire switchboard');
      // Verify internal lookup fields are stripped
      assert.equal(detail.student_id, undefined);
      assert.equal(detail.complaint_assigned_to, undefined);
    });
  });

  describe('Commitment Status Updates (CommitmentService.updateCommitmentStatus)', () => {
    test('11. assigned staff can update status from active to fulfilled', async () => {
      let txCommitted = false;
      const queries = [];

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {
          txCommitted = true;
        },
        rollback: async () => {},
        release: () => {},
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 42,
                  complaint_id: 10,
                  responsible_user_id: 15,
                  responsible_department_id: 3,
                  status: 'active',
                  original_deadline: '2026-12-01 12:00:00',
                  current_deadline: '2026-12-01 12:00:00',
                  complaint_department_id: 3
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 15, role: 'Staff', department_id: 3 };

      const result = await CommitmentService.updateCommitmentStatus(
        42,
        { status: 'fulfilled' },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(txCommitted, true);
      assert.equal(result.status, 'fulfilled');

      // 9. Verify original_deadline is NEVER in UPDATE statement
      const updateQuery = queries.find((q) => q.sql.includes('UPDATE commitments'));
      assert.ok(updateQuery, 'Must execute update query');
      assert.equal(
        updateQuery.sql.includes('original_deadline'),
        false,
        'original_deadline must NEVER be present in UPDATE query'
      );

      // 12. Verify audit log recorded status update
      const auditQuery = queries.find((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.ok(auditQuery);
      assert.equal(auditQuery.params[3], 'commitment_status_updated');

      // 15. Verify that complaint status was NOT modified (complaint resolved/closed bypass prevented)
      const hasComplaintUpdate = queries.some((q) => q.sql.includes('UPDATE complaints'));
      assert.equal(hasComplaintUpdate, false, 'Commitment fulfillment must not resolve or close complaints');
    });

    test('11c. rejects staff attempting to cancel a commitment with 403', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 42,
                  responsible_user_id: 15,
                  responsible_department_id: 3,
                  status: 'active',
                  complaint_department_id: 3
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 15, role: 'Staff', department_id: 3 };

      await assert.rejects(
        async () =>
          CommitmentService.updateCommitmentStatus(
            42,
            { status: 'cancelled' },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('Staff members cannot cancel commitments')
      );
    });

    test('11d. rejects student attempting to update commitment status with 403', async () => {
      const studentUser = { id: 8, role: 'Student' };

      await assert.rejects(
        async () =>
          CommitmentService.updateCommitmentStatus(42, { status: 'fulfilled' }, studentUser),
        (err) => err.status === 403 && err.message.includes('Students cannot update commitment status')
      );
    });

    test('11e. rejects invalid transition from cancelled (terminal state) with 400', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 42,
                  responsible_user_id: 15,
                  responsible_department_id: 3,
                  status: 'cancelled', // Terminal state
                  complaint_department_id: 3
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const adminUser = { id: 1, role: 'Administrator' };

      await assert.rejects(
        async () =>
          CommitmentService.updateCommitmentStatus(
            42,
            { status: 'active' },
            adminUser,
            '127.0.0.1',
            mockPool
          ),
        (err) =>
          err.status === 400 &&
          err.message.includes("Invalid commitment status transition from 'cancelled' to 'active'")
      );
    });

    test('11f. returns current status when target status is unchanged', async () => {
      let txCommitted = false;
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {
          txCommitted = true;
        },
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM commitments cm')) {
            return [
              [
                {
                  id: 42,
                  responsible_user_id: 15,
                  responsible_department_id: 3,
                  status: 'active',
                  complaint_department_id: 3
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const adminUser = { id: 1, role: 'Administrator' };

      const result = await CommitmentService.updateCommitmentStatus(
        42,
        { status: 'active' },
        adminUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(txCommitted, true);
      assert.equal(result.status, 'active');
      assert.equal(result.message, 'Status remains unchanged.');
    });

    describe('Task 6.1: Fulfilled Commitment Reopening Hardening', () => {
      test('HOD can reopen a fulfilled commitment within their department with a valid reason', async () => {
        let txCommitted = false;
        const queries = [];

        const mockConnection = {
          beginTransaction: async () => {},
          commit: async () => {
            txCommitted = true;
          },
          rollback: async () => {},
          release: () => {},
          query: async (sql, params) => {
            queries.push({ sql, params });
            if (sql.includes('FROM commitments cm')) {
              return [
                [
                  {
                    id: 55,
                    complaint_id: 20,
                    responsible_user_id: 14,
                    responsible_department_id: 3,
                    status: 'fulfilled',
                    original_deadline: '2026-12-01 10:00:00',
                    current_deadline: '2026-12-05 10:00:00',
                    complaint_department_id: 3
                  }
                ]
              ];
            }
            return [[]];
          }
        };

        const mockPool = { getConnection: async () => mockConnection };
        const hodUser = { id: 22, role: 'Department Head', department_id: 3 };

        const result = await CommitmentService.updateCommitmentStatus(
          55,
          {
            status: 'active',
            reason: 'Student reported recurring issue with water pressure in Block B'
          },
          hodUser,
          '127.0.0.1',
          mockPool
        );

        assert.equal(txCommitted, true);
        assert.equal(result.status, 'active');
        assert.equal(
          result.reason,
          'Student reported recurring issue with water pressure in Block B'
        );
        // Original and current deadlines remain strictly unchanged
        assert.equal(result.original_deadline, '2026-12-01 10:00:00');
        assert.equal(result.current_deadline, '2026-12-05 10:00:00');

        // Audit log check: verify reason and actor are recorded
        const auditQuery = queries.find((q) => q.sql.includes('INSERT INTO audit_logs'));
        assert.ok(auditQuery, 'Audit record must be logged');
        assert.equal(auditQuery.params[0], 22, 'Actor must be authenticated HOD user ID');
        assert.equal(auditQuery.params[1], 'commitment');
        assert.equal(auditQuery.params[2], 55);
        assert.equal(auditQuery.params[3], 'commitment_reopened');

        const newVals = JSON.parse(auditQuery.params[5]);
        assert.equal(newVals.status, 'active');
        assert.equal(
          newVals.reason,
          'Student reported recurring issue with water pressure in Block B'
        );

        // Verify update SQL query does NOT touch original_deadline or current_deadline
        const updateQuery = queries.find((q) => q.sql.includes('UPDATE commitments'));
        assert.ok(updateQuery);
        assert.equal(updateQuery.sql.includes('original_deadline'), false);
        assert.equal(updateQuery.sql.includes('current_deadline'), false);
      });

      test('Administrator can reopen a fulfilled commitment across departments with a valid reason', async () => {
        let txCommitted = false;
        const queries = [];

        const mockConnection = {
          beginTransaction: async () => {},
          commit: async () => {
            txCommitted = true;
          },
          rollback: async () => {},
          release: () => {},
          query: async (sql, params) => {
            queries.push({ sql, params });
            if (sql.includes('FROM commitments cm')) {
              return [
                [
                  {
                    id: 77,
                    complaint_id: 33,
                    responsible_user_id: 18,
                    responsible_department_id: 5,
                    status: 'fulfilled',
                    original_deadline: '2026-12-02 09:00:00',
                    current_deadline: '2026-12-02 09:00:00',
                    complaint_department_id: 5
                  }
                ]
              ];
            }
            return [[]];
          }
        };

        const mockPool = { getConnection: async () => mockConnection };
        const adminUser = { id: 1, role: 'Administrator' };

        const result = await CommitmentService.updateCommitmentStatus(
          77,
          {
            status: 'active',
            reopening_reason: 'Quality assurance inspection failed on electrical repair'
          },
          adminUser,
          '127.0.0.1',
          mockPool
        );

        assert.equal(txCommitted, true);
        assert.equal(result.status, 'active');
        assert.equal(result.original_deadline, '2026-12-02 09:00:00');
        assert.equal(result.current_deadline, '2026-12-02 09:00:00');

        const auditQuery = queries.find((q) => q.sql.includes('INSERT INTO audit_logs'));
        assert.ok(auditQuery);
        assert.equal(auditQuery.params[0], 1, 'Actor must be Admin user ID');
        const newVals = JSON.parse(auditQuery.params[5]);
        assert.equal(
          newVals.reopening_reason,
          'Quality assurance inspection failed on electrical repair'
        );
      });

      test('rejects reopening fulfilled commitment without a reason with 400', async () => {
        const mockConnection = {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            if (sql.includes('FROM commitments cm')) {
              return [
                [
                  {
                    id: 55,
                    status: 'fulfilled',
                    responsible_department_id: 3,
                    complaint_department_id: 3
                  }
                ]
              ];
            }
            return [[]];
          }
        };

        const mockPool = { getConnection: async () => mockConnection };
        const adminUser = { id: 1, role: 'Administrator' };

        await assert.rejects(
          async () =>
            CommitmentService.updateCommitmentStatus(
              55,
              { status: 'active' }, // No reason provided
              adminUser,
              '127.0.0.1',
              mockPool
            ),
          (err) =>
            err.status === 400 &&
            err.message.includes('Reopening a fulfilled commitment requires a non-empty, meaningful reason')
        );
      });

      test('rejects reopening fulfilled commitment with whitespace-only or short reason with 400', async () => {
        const mockConnection = {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            if (sql.includes('FROM commitments cm')) {
              return [
                [
                  {
                    id: 55,
                    status: 'fulfilled',
                    responsible_department_id: 3,
                    complaint_department_id: 3
                  }
                ]
              ];
            }
            return [[]];
          }
        };

        const mockPool = { getConnection: async () => mockConnection };
        const adminUser = { id: 1, role: 'Administrator' };

        await assert.rejects(
          async () =>
            CommitmentService.updateCommitmentStatus(
              55,
              { status: 'active', reason: '   ' },
              adminUser,
              '127.0.0.1',
              mockPool
            ),
          (err) =>
            err.status === 400 &&
            err.message.includes('Reopening a fulfilled commitment requires a non-empty, meaningful reason')
        );

        await assert.rejects(
          async () =>
            CommitmentService.updateCommitmentStatus(
              55,
              { status: 'active', reason: 'Fix' },
              adminUser,
              '127.0.0.1',
              mockPool
            ),
          (err) =>
            err.status === 400 &&
            err.message.includes('minimum 5 characters')
        );
      });

      test('rejects staff attempting to reopen a fulfilled commitment with 403', async () => {
        const mockConnection = {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => {},
          query: async (sql) => {
            if (sql.includes('FROM commitments cm')) {
              return [
                [
                  {
                    id: 55,
                    responsible_user_id: 15,
                    status: 'fulfilled',
                    complaint_department_id: 3
                  }
                ]
              ];
            }
            return [[]];
          }
        };

        const mockPool = { getConnection: async () => mockConnection };
        const staffUser = { id: 15, role: 'Staff', department_id: 3 };

        await assert.rejects(
          async () =>
            CommitmentService.updateCommitmentStatus(
              55,
              { status: 'active', reason: 'Staff attempting reopening' },
              staffUser,
              '127.0.0.1',
              mockPool
            ),
          (err) =>
            err.status === 403 && err.message.includes('Staff members cannot reopen commitments')
        );
      });

      test('rejects student attempting to reopen a fulfilled commitment with 403', async () => {
        const studentUser = { id: 8, role: 'Student' };

        await assert.rejects(
          async () =>
            CommitmentService.updateCommitmentStatus(
              55,
              { status: 'active', reason: 'Student attempting reopening' },
              studentUser
            ),
          (err) =>
            err.status === 403 &&
            err.message.includes('Students cannot update commitment status')
        );
      });
    });
  });

  describe('SQL Schema & Assignment Join Regression Tests (Task 7.5A)', () => {
    test('1. createCommitment uses active assignment join and real schema column names', async () => {
      const queries = [];
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM complaints c')) {
            return [[{ id: 10, student_id: 1, department_id: 2, status: 'in_progress', current_assigned_to: 15 }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 15, full_name: 'Staff John', email: 'john@campus.edu', department_id: 2, is_active: 1, role_name: 'Staff' }]];
          }
          if (sql.includes('INSERT INTO commitments')) {
            return [{ insertId: 77 }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 888 }];
          }
          return [[]];
        }
      };

      const mockPool = { getConnection: async () => mockConnection };
      const staffUser = { id: 15, role: 'Staff', department_id: 2 };
      const deadline = new Date(Date.now() + 86400000).toISOString();

      await CommitmentService.createCommitment(
        10,
        {
          required_action: 'Perform maintenance check on HVAC',
          expected_outcome: 'HVAC operational within specifications',
          deadline
        },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      // Verify Complaint query uses complaint_assignments join with unassigned_at IS NULL
      const complaintQuery = queries.find((q) => q.sql.includes('FROM complaints c'));
      assert.ok(complaintQuery, 'Expected query on complaints c');
      assert.ok(
        complaintQuery.sql.includes('LEFT JOIN complaint_assignments ca') &&
        complaintQuery.sql.includes('ca.unassigned_at IS NULL'),
        'Must use LEFT JOIN complaint_assignments with ca.unassigned_at IS NULL'
      );
      assert.ok(
        complaintQuery.sql.includes('ca.assigned_to AS current_assigned_to'),
        'Must alias ca.assigned_to AS current_assigned_to'
      );
      assert.equal(
        complaintQuery.sql.includes('SELECT id, student_id, department_id, current_assigned_to'),
        false,
        'Must NOT select non-existent complaints.current_assigned_to'
      );

      // Verify Roles query uses r.role_name
      const rolesQuery = queries.find((q) => q.sql.includes('FROM users u'));
      assert.ok(rolesQuery, 'Expected query on users u');
      assert.ok(rolesQuery.sql.includes('r.role_name'), 'Must query actual schema column r.role_name');
      assert.equal(rolesQuery.sql.includes('r.name AS role_name'), false, 'Must NOT query non-existent r.name');
    });

    test('2. getCommitmentsForComplaint uses active assignment join and d.department_name', async () => {
      const queries = [];
      const mockPool = {
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM complaints c')) {
            return [[{ id: 10, student_id: 1, department_id: 2, current_assigned_to: 15 }]];
          }
          if (sql.includes('FROM commitments cm')) {
            return [[{
              id: 77,
              complaint_id: 10,
              responsible_user_id: 15,
              responsible_user_name: 'Staff John',
              responsible_user_email: 'john@campus.edu',
              responsible_department_id: 2,
              responsible_department_name: 'HVAC Works',
              created_by: 15,
              created_by_name: 'Staff John',
              required_action: 'Perform maintenance',
              expected_outcome: 'HVAC operational',
              original_deadline: '2026-12-01 10:00:00',
              current_deadline: '2026-12-01 10:00:00',
              status: 'active',
              fulfilled_at: null,
              created_at: new Date(),
              updated_at: new Date()
            }]];
          }
          return [[]];
        }
      };

      const staffUser = { id: 15, role: 'Staff', department_id: 2 };
      await CommitmentService.getCommitmentsForComplaint(10, staffUser, mockPool);

      const complaintQuery = queries.find((q) => q.sql.includes('FROM complaints c'));
      assert.ok(
        complaintQuery.sql.includes('LEFT JOIN complaint_assignments ca') &&
        complaintQuery.sql.includes('ca.unassigned_at IS NULL'),
        'Must use LEFT JOIN complaint_assignments with unassigned_at IS NULL'
      );

      const commitmentsQuery = queries.find((q) => q.sql.includes('FROM commitments cm'));
      assert.ok(
        commitmentsQuery.sql.includes('d.department_name AS responsible_department_name'),
        'Must query d.department_name AS responsible_department_name'
      );
      assert.equal(commitmentsQuery.sql.includes('d.name AS responsible_department_name'), false);
    });

    test('3. getCommitmentById uses d.department_name and active assignment join', async () => {
      const queries = [];
      const mockPool = {
        query: async (sql, params) => {
          queries.push({ sql, params });
          if (sql.includes('FROM commitments cm')) {
            return [[{
              id: 77,
              complaint_id: 10,
              responsible_user_id: 15,
              responsible_user_name: 'Staff John',
              responsible_user_email: 'john@campus.edu',
              responsible_department_id: 2,
              responsible_department_name: 'HVAC Works',
              created_by: 15,
              created_by_name: 'Staff John',
              required_action: 'Perform maintenance',
              expected_outcome: 'HVAC operational',
              original_deadline: '2026-12-01 10:00:00',
              current_deadline: '2026-12-01 10:00:00',
              status: 'active',
              fulfilled_at: null,
              created_at: new Date(),
              updated_at: new Date(),
              student_id: 1,
              complaint_department_id: 2,
              complaint_assigned_to: 15
            }]];
          }
          return [[]];
        }
      };

      const staffUser = { id: 15, role: 'Staff', department_id: 2 };
      await CommitmentService.getCommitmentById(77, staffUser, mockPool);

      const detailQuery = queries.find((q) => q.sql.includes('FROM commitments cm'));
      assert.ok(detailQuery.sql.includes('d.department_name AS responsible_department_name'));
      assert.ok(
        detailQuery.sql.includes('LEFT JOIN complaint_assignments ca') &&
        detailQuery.sql.includes('ca.unassigned_at IS NULL')
      );
      assert.ok(detailQuery.sql.includes('ca.assigned_to AS complaint_assigned_to'));
      assert.equal(detailQuery.sql.includes('c.current_assigned_to'), false);
    });

    test('4. historical assignment (unassigned_at IS NOT NULL) does not grant staff access', async () => {
      // When a staff assignment is inactive, ca.unassigned_at IS NULL yields NULL
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            // Simulated result of LEFT JOIN when ca.unassigned_at IS NOT NULL (no active match)
            return [[{ id: 10, student_id: 1, department_id: 2, status: 'in_progress', current_assigned_to: null }]];
          }
          return [[]];
        }
      };

      const mockPool = {
        getConnection: async () => mockConnection,
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            return [[{ id: 10, student_id: 1, department_id: 2, current_assigned_to: null }]];
          }
          return [[]];
        }
      };

      const historicalStaff = { id: 15, role: 'Staff', department_id: 2 };

      // Creation rejected
      await assert.rejects(
        async () =>
          CommitmentService.createCommitment(
            10,
            {
              required_action: 'Perform maintenance check on HVAC',
              expected_outcome: 'HVAC operational within specifications',
              deadline: new Date(Date.now() + 86400000).toISOString()
            },
            historicalStaff,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('actively assigned to them')
      );

      // Scoped listing rejected
      await assert.rejects(
        async () => CommitmentService.getCommitmentsForComplaint(10, historicalStaff, mockPool),
        (err) => err.status === 403 && err.message.includes('not assigned to this complaint')
      );
    });

    test('5. Faculty commitment deadline cannot exceed HOD-assigned deadline (<= allowed, > rejected)', async () => {
      const hodDeadline = new Date(Date.now() + 5 * 86400000).toISOString();
      const laterDeadline = new Date(Date.now() + 7 * 86400000).toISOString();
      const mockConn = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            return [[{ id: 101, student_id: 5, department_id: 2, status: 'assigned', current_assigned_to: 12 }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 12, full_name: 'Staff User', email: 's@campus.edu', department_id: 2, is_active: 1, role_name: 'Staff' }]];
          }
          if (sql.includes('FROM commitments cm')) {
            return [[{ current_deadline: hodDeadline }]];
          }
          if (sql.includes('INSERT INTO commitments')) {
            return [{ insertId: 99 }];
          }
          if (sql.includes('INSERT INTO audit_logs') || sql.includes('INSERT INTO notifications')) {
            return [{ insertId: 1 }];
          }
          return [[]];
        }
      };
      const mockPool = { getConnection: async () => mockConn };
      const staffUser = { id: 12, role: 'Staff', department_id: 2 };

      // Exceeding HOD-assigned deadline must be rejected with 400
      await assert.rejects(
        () =>
          CommitmentService.createCommitment(
            101,
            {
              required_action: 'Inspect lab equipment thoroughly',
              expected_outcome: 'Lab equipment verified and fixed',
              deadline: laterDeadline
            },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('HOD-assigned deadline')
      );

      // Equal to HOD-assigned deadline must be allowed
      const ok = await CommitmentService.createCommitment(
        101,
        {
          required_action: 'Inspect lab equipment thoroughly',
          expected_outcome: 'Lab equipment verified and fixed',
          deadline: hodDeadline
        },
        staffUser,
        '127.0.0.1',
        mockPool
      );
      assert.equal(ok.id, 99);
    });
  });
});
