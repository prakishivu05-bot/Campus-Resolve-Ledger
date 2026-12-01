import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ComplaintService } from '../src/services/complaint.service.js';

describe('Complaint Service Tests (Database-Mocked)', () => {
  describe('createComplaint', () => {
    test('successfully creates complaint, initial status history, and audit log in a transaction', async () => {
      let txBegun = false;
      let txCommitted = false;
      const executedQueries = [];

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
          executedQueries.push({ sql, params });
          if (sql.includes('INSERT INTO complaints')) {
            return [{ insertId: 501 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM categories WHERE id = ?')) {
            return [[{ id: 1, category_name: 'Infrastructure' }]];
          }
          if (sql.includes('FROM departments WHERE id = ?')) {
            return [[{ id: 2, department_name: 'Civil Works' }]];
          }
          return [[]];
        },
        getConnection: async () => mockConnection
      };

      const result = await ComplaintService.createComplaint(
        10, // student ID
        {
          title: 'Ceiling fan not working',
          description: 'The ceiling fan in room 202 is making loud noises and stops rotating.',
          category_id: 1,
          department_id: 2,
          location: 'Room 202',
          severity: 'medium'
        },
        '127.0.0.1',
        mockPool
      );

      assert.equal(txBegun, true, 'Transaction must begin');
      assert.equal(txCommitted, true, 'Transaction must be committed');
      assert.equal(result.id, 501);
      assert.ok(result.complaint_code.startsWith('CMP-'));
      assert.equal(result.status, 'submitted');
      assert.equal(result.priority_score, 50.0);
      assert.equal(result.priority_level, 'medium');

      // Check executed queries inside transaction
      const hasStatusHistoryInsert = executedQueries.some((q) =>
        q.sql.includes('INSERT INTO complaint_status_history')
      );
      assert.equal(hasStatusHistoryInsert, true, 'Must record initial status history');

      const hasAuditLogInsert = executedQueries.some((q) =>
        q.sql.includes('INSERT INTO audit_logs')
      );
      assert.equal(hasAuditLogInsert, true, 'Must record audit log entry');
    });

    test('rolls back transaction when an internal operation fails', async () => {
      let txRolledBack = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {
          txRolledBack = true;
        },
        release: () => {},
        query: async (sql) => {
          if (sql.includes('INSERT INTO complaints')) {
            return [{ insertId: 502 }];
          }
          if (sql.includes('INSERT INTO complaint_status_history')) {
            throw new Error('Database disk full error');
          }
          return [[]];
        }
      };

      const mockPool = {
        query: async () => [[{ id: 1, category_name: 'IT' }]],
        getConnection: async () => mockConnection
      };

      await assert.rejects(
        async () =>
          ComplaintService.createComplaint(
            10,
            {
              title: 'Wi-Fi outage in library',
              description: 'Wi-Fi network connection drops constantly on the 2nd floor.',
              category_id: 1,
              location: 'Library',
              severity: 'high'
            },
            '127.0.0.1',
            mockPool
          ),
        /Database disk full error/
      );

      assert.equal(txRolledBack, true, 'Transaction must be rolled back on error');
    });

    test('rolls back transaction when audit log insertion fails', async () => {
      let txRolledBack = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {
          txRolledBack = true;
        },
        release: () => {},
        query: async (sql) => {
          if (sql.includes('INSERT INTO complaints')) return [{ insertId: 503 }];
          if (sql.includes('INSERT INTO complaint_status_history')) return [{ insertId: 1 }];
          if (sql.includes('INSERT INTO audit_logs')) throw new Error('Audit table failure');
          return [[]];
        }
      };

      const mockPool = {
        query: async () => [[{ id: 1, category_name: 'IT' }]],
        getConnection: async () => mockConnection
      };

      await assert.rejects(
        async () =>
          ComplaintService.createComplaint(
            10,
            {
              title: 'Projector failure in Hall B',
              description: 'Projector HDMI port broken in lecture hall B.',
              category_id: 1,
              location: 'Hall B',
              severity: 'medium'
            },
            '127.0.0.1',
            mockPool
          ),
        /Audit table failure/
      );

      assert.equal(txRolledBack, true);
    });

    test('handles complaint_code collision by retrying with a new code and succeeding', async () => {
      let attempts = 0;
      let txCommitted = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {
          txCommitted = true;
        },
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('INSERT INTO complaints')) {
            attempts++;
            if (attempts === 1) {
              const dupError = new Error('Duplicate entry for key complaints.complaint_code');
              dupError.code = 'ER_DUP_ENTRY';
              dupError.errno = 1062;
              throw dupError;
            }
            return [{ insertId: 504 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        query: async () => [[{ id: 1, category_name: 'IT' }]],
        getConnection: async () => mockConnection
      };

      const result = await ComplaintService.createComplaint(
        10,
        {
          title: 'Power socket broken',
          description: 'Socket on wall in computer lab 3 is sparking.',
          category_id: 1,
          location: 'Lab 3',
          severity: 'critical'
        },
        '127.0.0.1',
        mockPool
      );

      assert.equal(attempts, 2, 'Should retry on collision and succeed on second attempt');
      assert.equal(txCommitted, true);
      assert.equal(result.id, 504);
    });

    test('rejects submission with non-existent category', async () => {
      const mockPool = {
        query: async () => [[]] // Category not found
      };

      await assert.rejects(
        async () =>
          ComplaintService.createComplaint(
            10,
            {
              title: 'Valid title for issue',
              description: 'Valid description for issue testing.',
              category_id: 999,
              location: 'Campus',
              severity: 'low'
            },
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('category does not exist')
      );
    });
  });

  describe('getComplaints role-based scoping', () => {
    test('restricts student visibility to only their own complaints', async () => {
      let capturedSql = '';
      let capturedParams = [];

      const mockPool = {
        query: async (sql, params) => {
          if (sql.includes('COUNT(')) {
            return [[{ totalCount: 2 }]];
          }
          capturedSql = sql;
          capturedParams = params;
          return [
            [
              { id: 1, title: 'My complaint', student_id: 10, status: 'submitted' },
              { id: 2, title: 'My second complaint', student_id: 10, status: 'in_progress' }
            ]
          ];
        }
      };

      const studentUser = { id: 10, role: 'Student' };
      const result = await ComplaintService.getComplaints(studentUser, { page: 1, limit: 10 }, mockPool);

      assert.equal(result.pagination.total, 2);
      assert.ok(capturedSql.includes('c.student_id = ?'), 'SQL must scope by student_id');
      assert.ok(capturedParams.includes(10), 'Must pass student user ID');
    });

    test('restricts staff visibility to complaints assigned to them', async () => {
      let capturedSql = '';
      let capturedParams = [];

      const mockPool = {
        query: async (sql, params) => {
          if (sql.includes('COUNT(')) return [[{ totalCount: 1 }]];
          capturedSql = sql;
          capturedParams = params;
          return [[{ id: 3, title: 'Assigned complaint', status: 'in_progress' }]];
        }
      };

      const staffUser = { id: 20, role: 'Staff' };
      await ComplaintService.getComplaints(staffUser, { page: 1, limit: 10 }, mockPool);

      assert.ok(capturedSql.includes('ca.assigned_to = ?'), 'SQL must scope by ca.assigned_to');
      assert.ok(capturedParams.includes(20), 'Must pass staff user ID');
    });

    test('restricts Department Head visibility to their authorized department', async () => {
      let capturedSql = '';
      let capturedParams = [];

      const mockPool = {
        query: async (sql, params) => {
          if (sql.includes('COUNT(')) return [[{ totalCount: 1 }]];
          capturedSql = sql;
          capturedParams = params;
          return [[{ id: 4, title: 'Dept complaint', department_id: 3 }]];
        }
      };

      const hodUser = { id: 30, role: 'Department Head', department_id: 3 };
      await ComplaintService.getComplaints(hodUser, { page: 1, limit: 10 }, mockPool);

      assert.ok(capturedSql.includes('c.department_id = ?'), 'SQL must scope by c.department_id');
      assert.ok(capturedParams.includes(3), 'Must pass HOD department ID');
    });

    test('allows Administrator global access without department restriction', async () => {
      let capturedSql = '';

      const mockPool = {
        query: async (sql) => {
          if (sql.includes('COUNT(')) return [[{ totalCount: 10 }]];
          capturedSql = sql;
          return [[{ id: 5, title: 'Global complaint' }]];
        }
      };

      const adminUser = { id: 1, role: 'Administrator' };
      await ComplaintService.getComplaints(adminUser, { page: 1, limit: 10 }, mockPool);

      assert.equal(capturedSql.includes('c.student_id = ?'), false);
      assert.equal(capturedSql.includes('ca.assigned_to = ?'), false);
    });
  });

  describe('getComplaintById ownership checks', () => {
    test('rejects student attempting to retrieve another student complaint with 404', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            return [
              [
                {
                  id: 100,
                  student_id: 99, // Owned by another student
                  title: 'Private complaint'
                }
              ]
            ];
          }
          return [[]];
        }
      };

      const studentUser = { id: 10, role: 'Student' };

      await assert.rejects(
        async () => ComplaintService.getComplaintById(100, studentUser, mockPool),
        (err) => err.status === 404 && err.message === 'Complaint not found.'
      );
    });

    test('allows student to retrieve their own complaint details', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            return [
              [
                {
                  id: 100,
                  complaint_code: 'CMP-2026-A1B2C',
                  student_id: 10,
                  title: 'My complaint',
                  category_name: 'IT',
                  status: 'submitted'
                }
              ]
            ];
          }
          if (sql.includes('FROM complaint_status_history')) {
            return [[{ id: 1, new_status: 'submitted' }]];
          }
          if (sql.includes('FROM complaint_assignments')) {
            return [[]];
          }
          return [[]];
        }
      };

      const studentUser = { id: 10, role: 'Student' };
      const complaint = await ComplaintService.getComplaintById(100, studentUser, mockPool);

      assert.equal(complaint.id, 100);
      assert.equal(complaint.complaint_code, 'CMP-2026-A1B2C');
      assert.ok(Array.isArray(complaint.status_history));
    });
  });

  describe('assignComplaint and reassignment', () => {
    test('successfully assigns complaint to active staff member', async () => {
      let unassignedUpdated = false;
      let newAssignmentInserted = false;
      let statusUpdated = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaint_assignments WHERE complaint_id = ?')) {
            return [[]]; // No existing assignment
          }
          if (sql.includes('INSERT INTO complaint_assignments')) {
            newAssignmentInserted = true;
            return [{ insertId: 1 }];
          }
          if (sql.includes('SET status = \'assigned\'')) {
            statusUpdated = true;
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO complaint_status_history')) {
            return [{ insertId: 1 }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 1 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 50, complaint_code: 'CMP-2026-X1Y2Z', department_id: 2, status: 'submitted' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 25, full_name: 'Staff John', department_id: 2, is_active: 1, role: 'Staff' }]];
          }
          return [[]];
        },
        getConnection: async () => mockConnection
      };

      const adminUser = { id: 1, role: 'Administrator' };
      const result = await ComplaintService.assignComplaint(
        50,
        { assigned_to: 25, department_id: 2, assignment_notes: 'Priority task' },
        adminUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.assigned_to, 25);
      assert.equal(result.is_reassignment, false);
      assert.equal(newAssignmentInserted, true);
      assert.equal(statusUpdated, true);
    });

    test('reassignment closes previous active assignment', async () => {
      let unassignedUpdated = false;

      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM complaint_assignments WHERE complaint_id = ?')) {
            return [[{ id: 88, assigned_to: 20 }]]; // Existing active assignment
          }
          if (sql.includes('UPDATE complaint_assignments SET unassigned_at')) {
            unassignedUpdated = true;
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO complaint_assignments')) {
            return [{ insertId: 2 }];
          }
          if (sql.includes('UPDATE complaints')) {
            return [{ affectedRows: 1 }];
          }
          if (sql.includes('INSERT INTO audit_logs')) {
            return [{ insertId: 2 }];
          }
          return [[]];
        }
      };

      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 50, complaint_code: 'CMP-2026-X1Y2Z', department_id: 2, status: 'assigned' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 26, full_name: 'Staff Sarah', department_id: 2, is_active: 1, role: 'Staff' }]];
          }
          return [[]];
        },
        getConnection: async () => mockConnection
      };

      const adminUser = { id: 1, role: 'Administrator' };
      const result = await ComplaintService.assignComplaint(
        50,
        { assigned_to: 26, department_id: 2 },
        adminUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(unassignedUpdated, true, 'Prior assignment must be closed with unassigned_at timestamp');
      assert.equal(result.is_reassignment, true);
    });

    test('rejects assignment to an inactive user', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 50, department_id: 2, status: 'submitted' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 25, is_active: 0, role: 'Staff' }]]; // Inactive staff
          }
          return [[]];
        }
      };

      const adminUser = { id: 1, role: 'Administrator' };

      await assert.rejects(
        async () =>
          ComplaintService.assignComplaint(50, { assigned_to: 25 }, adminUser, '127.0.0.1', mockPool),
        (err) => err.status === 400 && err.message.includes('inactive user')
      );
    });

    test('rejects Department Head assigning complaint to staff in another department', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 50, department_id: 2, status: 'submitted' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 25, full_name: 'Other Dept Staff', department_id: 3, is_active: 1, role: 'Staff' }]];
          }
          return [[]];
        }
      };

      const hodUser = { id: 30, role: 'Department Head', department_id: 2 };

      await assert.rejects(
        async () =>
          ComplaintService.assignComplaint(50, { assigned_to: 25 }, hodUser, '127.0.0.1', mockPool),
        (err) => err.status === 403 && err.message.includes('within their own department')
      );
    });

    test('rejects Department Head assigning complaint routed to another department', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 51, department_id: 5, status: 'submitted' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 25, department_id: 2, is_active: 1, role: 'Staff' }]];
          }
          return [[]];
        }
      };

      const hodUser = { id: 30, role: 'Department Head', department_id: 2 };

      await assert.rejects(
        async () =>
          ComplaintService.assignComplaint(51, { assigned_to: 25 }, hodUser, '127.0.0.1', mockPool),
        (err) => err.status === 403 && err.message.includes('routed to their own department')
      );
    });

    test('rejects assignment to user with Student role', async () => {
      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints WHERE id = ?')) {
            return [[{ id: 52, department_id: 2, status: 'submitted' }]];
          }
          if (sql.includes('FROM users u')) {
            return [[{ id: 99, department_id: 2, is_active: 1, role: 'Student' }]];
          }
          return [[]];
        }
      };

      const adminUser = { id: 1, role: 'Administrator' };

      await assert.rejects(
        async () =>
          ComplaintService.assignComplaint(52, { assigned_to: 99 }, adminUser, '127.0.0.1', mockPool),
        (err) => err.status === 400 && err.message.includes('Staff or Department Head')
      );
    });
  });

  describe('updateComplaintStatus transitions', () => {
    test('allows staff to transition assigned complaint to in_progress', async () => {
      const mockConnection = {
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async () => [{ affectedRows: 1 }]
      };

      const mockPool = {
        query: async (sql) => {
          if (sql.includes('FROM complaints c')) {
            return [
              [
                {
                  id: 70,
                  complaint_code: 'CMP-2026-0001',
                  status: 'assigned',
                  department_id: 2,
                  current_assigned_to: 15 // Assigned to this staff member
                }
              ]
            ];
          }
          return [[]];
        },
        getConnection: async () => mockConnection
      };

      const staffUser = { id: 15, role: 'Staff' };
      const result = await ComplaintService.updateComplaintStatus(
        70,
        { status: 'in_progress', remarks: 'Work has begun on the breaker' },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.previous_status, 'assigned');
      assert.equal(result.new_status, 'in_progress');
    });

    test('rejects staff attempting to transition unassigned complaint', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 71,
              status: 'assigned',
              department_id: 2,
              current_assigned_to: 99 // Assigned to someone else
            }
          ]
        ]
      };

      const staffUser = { id: 15, role: 'Staff' };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            71,
            { status: 'in_progress' },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('assigned to them')
      );
    });

    test('rejects staff attempting to mark complaint resolved directly (requires student verification)', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 72,
              status: 'in_progress',
              department_id: 2,
              current_assigned_to: 15
            }
          ]
        ]
      };

      const staffUser = { id: 15, role: 'Staff' };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            72,
            { status: 'resolved' },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('prohibited without the student resolution-verification workflow')
      );
    });

    test('rejects staff attempting to resolve complaint from awaiting_verification', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 72,
              status: 'awaiting_verification',
              department_id: 2,
              current_assigned_to: 15
            }
          ]
        ]
      };

      const staffUser = { id: 15, role: 'Staff' };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            72,
            { status: 'resolved' },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('prohibited without the student resolution-verification workflow')
      );
    });

    test('rejects Administrator attempting to directly mark complaint resolved or closed in Task 5', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 74,
              status: 'awaiting_verification',
              department_id: 2,
              current_assigned_to: 15
            }
          ]
        ]
      };

      const adminUser = { id: 1, role: 'Administrator' };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            74,
            { status: 'resolved' },
            adminUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('prohibited without the student resolution-verification workflow')
      );

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            74,
            { status: 'closed' },
            adminUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('prohibited without the student resolution-verification workflow')
      );
    });

    test('rejects Department Head attempting to directly mark complaint resolved or closed in Task 5', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 75,
              status: 'in_progress',
              department_id: 2,
              current_assigned_to: 15
            }
          ]
        ]
      };

      const hodUser = { id: 30, role: 'Department Head', department_id: 2 };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            75,
            { status: 'resolved' },
            hodUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('prohibited without the student resolution-verification workflow')
      );
    });

    test('rejects illegal status transition (e.g. submitted -> awaiting_verification)', async () => {
      const mockPool = {
        query: async () => [
          [
            {
              id: 73,
              status: 'submitted',
              department_id: 2,
              current_assigned_to: null
            }
          ]
        ]
      };

      const adminUser = { id: 1, role: 'Administrator' };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            73,
            { status: 'awaiting_verification' },
            adminUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Invalid status transition')
      );
    });
  });
});
