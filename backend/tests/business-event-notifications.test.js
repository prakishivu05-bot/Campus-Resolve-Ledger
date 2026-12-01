import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ComplaintService } from '../src/services/complaint.service.js';
import { CommitmentService } from '../src/services/commitment.service.js';
import { ExtensionService } from '../src/services/extension.service.js';
import { ResolutionService } from '../src/services/resolution.service.js';
import { NotificationService } from '../src/services/notification.service.js';

describe('Task 9.3B — Transactional Business-Event Notification Tests', () => {
  // Helper to create a test harness with mock DB capturing all queries and notifications
  function createNotificationHarness({
    mockComplaint = {
      id: 101,
      complaint_code: 'CMP-2026-0001',
      title: 'Lab AC Breakdown',
      student_id: 50,
      department_id: 2,
      status: 'submitted',
      assigned_to: null,
      current_assigned_to: null
    },
    mockDepartment = {
      id: 2,
      department_name: 'IT Services',
      department_head_id: 80
    },
    mockStaff = {
      id: 25,
      department_id: 2,
      is_active: 1,
      role: 'Staff',
      role_name: 'Staff'
    },
    mockOutgoingStaff = {
      id: 24,
      department_id: 2,
      is_active: 1,
      role: 'Staff',
      role_name: 'Staff'
    },
    hasPendingExtension = false,
    hasSubmittedResolution = false,
    failOnNotification = false
  } = {}) {
    let txBegun = false;
    let txCommitted = false;
    let txRolledBack = false;
    const executedQueries = [];
    const createdNotifications = [];

    const mockConn = {
      beginTransaction: async () => { txBegun = true; },
      commit: async () => { txCommitted = true; },
      rollback: async () => { txRolledBack = true; },
      release: () => {},
      query: async (sql, params = []) => {
        executedQueries.push({ sql, params });

        // Simulated failure on notification insert to test rollback
        if (failOnNotification && sql.includes('INSERT INTO notifications')) {
          throw new Error('Simulated notification database write failure');
        }

        // Notifications insert capture
        if (sql.includes('INSERT INTO notifications')) {
          const [recId, cmpId, cmtId, nType, title, msg] = params;
          const notif = {
            id: createdNotifications.length + 1,
            recipient_user_id: recId,
            complaint_id: cmpId,
            commitment_id: cmtId,
            notification_type: nType,
            title,
            message: msg
          };
          createdNotifications.push(notif);
          return [{ insertId: notif.id, affectedRows: 1 }];
        }

        // Departments
        if (sql.includes('FROM departments')) {
          return [[mockDepartment]];
        }

        // Categories
        if (sql.includes('FROM categories')) {
          return [[{ id: 1, category_name: 'Infrastructure' }]];
        }

        // Users lookup
        if (sql.includes('FROM users')) {
          const uId = params[0];
          if (uId === mockStaff.id) return [[mockStaff]];
          if (uId === mockOutgoingStaff.id) return [[mockOutgoingStaff]];
          if (uId === mockDepartment.department_head_id) return [[{ id: mockDepartment.department_head_id, role: 'Department Head', role_name: 'Department Head', is_active: 1 }]];
          if (uId === mockComplaint.student_id) return [[{ id: mockComplaint.student_id, role: 'Student', role_name: 'Student', is_active: 1 }]];
          return [[mockStaff]];
        }

        // Complaint lock / select
        if (sql.includes('FROM complaints')) {
          return [[{
            ...mockComplaint,
            current_assigned_to: mockComplaint.current_assigned_to ?? mockComplaint.assigned_to
          }]];
        }

        // Complaint insert
        if (sql.includes('INSERT INTO complaints')) {
          return [{ insertId: mockComplaint.id }];
        }

        // Complaint status history
        if (sql.includes('INSERT INTO complaint_status_history')) {
          return [{ insertId: 701 }];
        }

        // Complaint assignment queries
        if (sql.includes('FROM complaint_assignments WHERE complaint_id = ? AND unassigned_at IS NULL')) {
          if (mockComplaint.assigned_to) {
            return [[{ id: 11, complaint_id: mockComplaint.id, assigned_to: mockComplaint.assigned_to }]];
          }
          return [[]];
        }
        if (sql.includes('UPDATE complaint_assignments SET unassigned_at = CURRENT_TIMESTAMP')) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO complaint_assignments')) {
          return [{ insertId: 12 }];
        }

        // Update complaints
        if (sql.includes('UPDATE complaints')) {
          return [{ affectedRows: 1 }];
        }

        // Commitments insert
        if (sql.includes('INSERT INTO commitments')) {
          return [{ insertId: 301 }];
        }

        // Commitments select
        if (sql.includes('FROM commitments')) {
          return [[{
            id: 301,
            complaint_id: mockComplaint.id,
            responsible_user_id: mockStaff.id,
            responsible_department_id: mockDepartment.id,
            student_id: mockComplaint.student_id,
            original_deadline: '2026-12-15 10:00:00',
            current_deadline: '2026-12-15 10:00:00',
            status: 'active',
            complaint_department_id: mockDepartment.id
          }]];
        }

        // Deadline extensions select
        if (sql.includes('FROM deadline_extensions')) {
          if (hasPendingExtension) {
            return [[{
              id: 401,
              commitment_id: 301,
              complaint_id: mockComplaint.id,
              requested_by: mockStaff.id,
              previous_deadline: '2026-12-15 10:00:00',
              requested_deadline: '2026-12-25 10:00:00',
              approval_status: 'pending',
              student_id: mockComplaint.student_id
            }]];
          }
          return [[]];
        }

        // Deadline extensions insert/update
        if (sql.includes('INSERT INTO deadline_extensions')) {
          return [{ insertId: 401 }];
        }
        if (sql.includes('UPDATE deadline_extensions') || sql.includes('UPDATE commitments')) {
          return [{ affectedRows: 1 }];
        }

        // Resolutions select
        if (sql.includes('FROM resolutions')) {
          if (hasSubmittedResolution) {
            return [[{
              id: 501,
              complaint_id: mockComplaint.id,
              submitted_by: mockStaff.id,
              status: 'submitted',
              resolution_description: 'Replaced compressor and verified cooling temperature'
            }]];
          }
          return [[]];
        }

        // Resolutions insert/update
        if (sql.includes('INSERT INTO resolutions') || sql.includes('INSERT INTO resolution_verifications')) {
          return [{ insertId: 501 }];
        }
        if (sql.includes('UPDATE resolutions')) {
          return [{ affectedRows: 1 }];
        }

        // Audit logs
        if (sql.includes('INSERT INTO audit_logs')) {
          return [{ insertId: 901 }];
        }

        return [[]];
      }
    };

    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql, params) => mockConn.query(sql, params)
    };

    return {
      mockPool,
      mockConn,
      getTxState: () => ({ txBegun, txCommitted, txRolledBack }),
      getNotifications: () => createdNotifications
    };
  }

  // =========================================================================
  // 1. Complaint Lifecycle Notifications
  // =========================================================================
  describe('1. Complaint Business Events', () => {
    test('1a. createComplaint notifies student and department head transactionally', async () => {
      const { mockPool, getTxState, getNotifications } = createNotificationHarness();

      const studentId = 50;
      await ComplaintService.createComplaint(
        studentId,
        {
          title: 'Lab AC Breakdown',
          description: 'The AC unit in Lab 3 is leaking water continuously.',
          category_id: 1,
          department_id: 2,
          location: 'Lab 3',
          severity: 'medium'
        },
        '127.0.0.1',
        mockPool
      );

      const tx = getTxState();
      assert.equal(tx.txCommitted, true, 'Transaction committed');

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Must create 2 notifications (Student + HOD)');

      // Student notification
      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'complaint_submitted');
      assert.match(studentNotif.title, /Submitted/);

      // HOD notification
      const hodNotif = notifs.find((n) => n.recipient_user_id === 80);
      assert.ok(hodNotif);
      assert.equal(hodNotif.notification_type, 'complaint_submitted');
      assert.match(hodNotif.title, /Departmental Complaint/);
    });

    test('1b. assignComplaint notifies newly assigned staff and student', async () => {
      const { mockPool, getNotifications } = createNotificationHarness();

      const hodUser = { id: 80, role: 'Department Head', department_id: 2 };
      await ComplaintService.assignComplaint(
        101,
        {
          assigned_to: 25,
          assignment_notes: 'Assigned to senior technician'
        },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Must create 2 notifications (Staff + Student)');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'complaint_assigned');
      assert.match(staffNotif.title, /New Complaint Assigned/);

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'complaint_assigned');
      assert.match(studentNotif.title, /Assigned to Staff/);
    });

    test('1c. assignComplaint on reassignment notifies new staff, student, and outgoing staff', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'assigned',
          assigned_to: 24,
          current_assigned_to: 24
        }
      });

      const hodUser = { id: 80, role: 'Department Head', department_id: 2 };
      await ComplaintService.assignComplaint(
        101,
        {
          assigned_to: 25,
          assignment_notes: 'Reassigned due to workload'
        },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 3, 'Must create 3 notifications (New staff + Student + Outgoing staff)');

      assert.ok(notifs.find((n) => n.recipient_user_id === 25)); // new staff
      assert.ok(notifs.find((n) => n.recipient_user_id === 50)); // student
      const outgoingNotif = notifs.find((n) => n.recipient_user_id === 24); // outgoing staff
      assert.ok(outgoingNotif);
      assert.equal(outgoingNotif.notification_type, 'complaint_reassigned');
      assert.match(outgoingNotif.title, /Reassigned/);
    });

    test('1d. updateComplaintStatus notifies student and assigned staff of lifecycle changes', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'assigned',
          assigned_to: 25,
          current_assigned_to: 25
        }
      });

      const staffUser = { id: 25, role: 'Staff', department_id: 2 };
      await ComplaintService.updateComplaintStatus(
        101,
        {
          status: 'in_progress',
          remarks: 'Technician arrived on site and commenced repairs'
        },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 1, 'Only student notified when staff changed status');
      assert.equal(notifs[0].recipient_user_id, 50);
      assert.equal(notifs[0].notification_type, 'complaint_status_updated');
      assert.match(notifs[0].title, /Status Updated/);
    });
  });

  // =========================================================================
  // 2. Commitment Lifecycle Notifications
  // =========================================================================
  describe('2. Commitment Business Events', () => {
    test('2a. createCommitment notifies student and responsible staff', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'assigned',
          current_assigned_to: 25
        }
      });

      const hodUser = { id: 80, role: 'Department Head', department_id: 2 };
      await CommitmentService.createCommitment(
        101,
        {
          required_action: 'Replace AC compressor with new unit',
          expected_outcome: 'AC fully cooling and functional',
          deadline: '2026-12-15T10:00:00.000Z',
          responsible_user_id: 25
        },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies student and assigned staff');

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'commitment_created');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'commitment_created');
    });

    test('2b. updateCommitmentStatus notifies student and HOD on fulfillment / cancellation', async () => {
      const { mockPool, getNotifications } = createNotificationHarness();

      const staffUser = { id: 25, role: 'Staff', department_id: 2 };
      await CommitmentService.updateCommitmentStatus(
        301,
        { status: 'fulfilled' },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies student and HOD');

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'commitment_fulfilled');

      const hodNotif = notifs.find((n) => n.recipient_user_id === 80);
      assert.ok(hodNotif);
      assert.equal(hodNotif.notification_type, 'commitment_fulfilled');
    });
  });

  // =========================================================================
  // 3. Deadline Extension Lifecycle Notifications
  // =========================================================================
  describe('3. Deadline Extension Business Events', () => {
    test('3a. requestExtension notifies department head', async () => {
      const { mockPool, getNotifications } = createNotificationHarness();

      const staffUser = { id: 25, role: 'Staff', department_id: 2 };
      await ExtensionService.requestExtension(
        301,
        {
          requested_deadline: '2026-12-25T10:00:00.000Z',
          reason: 'Awaiting specialized compressor delivery from external vendor'
        },
        staffUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 1, 'Notifies HOD of extension request');
      assert.equal(notifs[0].recipient_user_id, 80);
      assert.equal(notifs[0].notification_type, 'extension_requested');
      assert.match(notifs[0].title, /Deadline Extension Requested/);
    });

    test('3b. approveExtension notifies requesting staff and student', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        hasPendingExtension: true
      });

      const hodUser = { id: 80, role: 'Department Head', department_id: 2 };
      await ExtensionService.approveExtension(
        401,
        { remarks: 'Extension approved due to vendor supply delay' },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies staff and student');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'extension_approved');

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'extension_approved');
    });

    test('3c. rejectExtension notifies requesting staff and student', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        hasPendingExtension: true
      });

      const hodUser = { id: 80, role: 'Department Head', department_id: 2 };
      await ExtensionService.rejectExtension(
        401,
        { remarks: 'Deadline cannot be extended past the academic semester end date.' },
        hodUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies staff and student');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'extension_rejected');

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'extension_rejected');
    });
  });

  // =========================================================================
  // 4. Resolution Lifecycle Notifications
  // =========================================================================
  describe('4. Resolution Business Events', () => {
    test('4a. submitResolution notifies complaint owner and HOD', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'assigned',
          current_assigned_to: 25
        },
        hasSubmittedResolution: false
      });

      const staffUser = { id: 25, role: 'Staff', department_id: 2 };
      await ResolutionService.submitResolution(
        101,
        {
          resolution_description: 'Replaced compressor and verified cooling temperature at 18 degrees Celsius.',
          commitment_id: 301
        },
        [],
        staffUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies student and HOD');

      const studentNotif = notifs.find((n) => n.recipient_user_id === 50);
      assert.ok(studentNotif);
      assert.equal(studentNotif.notification_type, 'resolution_submitted');
      assert.match(studentNotif.title, /Resolution Proof Submitted/);

      const hodNotif = notifs.find((n) => n.recipient_user_id === 80);
      assert.ok(hodNotif);
      assert.equal(hodNotif.notification_type, 'resolution_submitted');
    });

    test('4b. verifyResolution (acceptance) notifies submitting staff and HOD', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'awaiting_verification'
        },
        hasSubmittedResolution: true
      });

      const studentUser = { id: 50, role: 'Student' };
      await ResolutionService.verifyResolution(
        501,
        { decision: 'accepted' },
        studentUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies staff and HOD');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'resolution_accepted');

      const hodNotif = notifs.find((n) => n.recipient_user_id === 80);
      assert.ok(hodNotif);
      assert.equal(hodNotif.notification_type, 'resolution_accepted');
    });

    test('4c. verifyResolution (dispute) notifies submitting staff and HOD with remarks', async () => {
      const { mockPool, getNotifications } = createNotificationHarness({
        mockComplaint: {
          id: 101,
          complaint_code: 'CMP-2026-0001',
          title: 'Lab AC Breakdown',
          student_id: 50,
          department_id: 2,
          status: 'awaiting_verification'
        },
        hasSubmittedResolution: true
      });

      const studentUser = { id: 50, role: 'Student' };
      await ResolutionService.verifyResolution(
        501,
        {
          decision: 'disputed',
          remarks: 'The AC unit is still making rattling noises and water is dripping onto desk 4.'
        },
        studentUser,
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      assert.equal(notifs.length, 2, 'Notifies staff and HOD');

      const staffNotif = notifs.find((n) => n.recipient_user_id === 25);
      assert.ok(staffNotif);
      assert.equal(staffNotif.notification_type, 'resolution_disputed');
      assert.match(staffNotif.message, /rattling noises/);

      const hodNotif = notifs.find((n) => n.recipient_user_id === 80);
      assert.ok(hodNotif);
      assert.equal(hodNotif.notification_type, 'resolution_disputed');
    });
  });

  // =========================================================================
  // 5. Transactional Integrity & Rollback Atomicity
  // =========================================================================
  describe('5. Transactional Coupling & Rollback Atomicity', () => {
    test('5a. Failure during notification creation rolls back entire business transaction', async () => {
      const { mockPool, getTxState } = createNotificationHarness({
        failOnNotification: true
      });

      const studentId = 50;
      await assert.rejects(
        async () =>
          ComplaintService.createComplaint(
            studentId,
            {
              title: 'Lab AC Breakdown',
              description: 'The AC unit in Lab 3 is leaking water continuously.',
              category_id: 1,
              department_id: 2,
              location: 'Lab 3',
              severity: 'medium'
            },
            '127.0.0.1',
            mockPool
          ),
        /Simulated notification database write failure/
      );

      const tx = getTxState();
      assert.equal(tx.txBegun, true, 'Transaction began');
      assert.equal(tx.txRolledBack, true, 'Transaction must be rolled back on notification error');
      assert.equal(tx.txCommitted, false, 'Transaction must not commit');
    });

    test('5b. Duplicate recipient suppression prevents redundant notifications when HOD is the student', async () => {
      // Setup where HOD user is also the student submitting the complaint
      const { mockPool, getNotifications } = createNotificationHarness({
        mockDepartment: {
          id: 2,
          department_name: 'IT Services',
          department_head_id: 50 // HOD is user 50 (same as student)
        }
      });

      const studentId = 50;
      await ComplaintService.createComplaint(
        studentId,
        {
          title: 'Staff Room Wiring Issue',
          description: 'Wiring in room 201 has exposed conductors needing immediate replacement.',
          category_id: 1,
          department_id: 2,
          location: 'Room 201',
          severity: 'high'
        },
        '127.0.0.1',
        mockPool
      );

      const notifs = getNotifications();
      // Should notify student once, but should NOT duplicate notification for HOD
      assert.equal(notifs.length, 1, 'Only one notification sent when HOD and student are same user');
      assert.equal(notifs[0].recipient_user_id, 50);
      assert.equal(notifs[0].notification_type, 'complaint_submitted');
    });
  });
});
