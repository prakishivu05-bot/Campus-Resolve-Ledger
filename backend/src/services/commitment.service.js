import pool from '../config/database.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { EscalationService } from './escalation.service.js';
import { ApiError } from '../utils/errors.js';
import { isFacultyRole, isHodRole, isSystemAdminRole } from '../utils/roles.js';

/**
 * Valid status transitions for commitments.
 * Terminal states or restricted transitions are strictly enforced.
 */
export const ALLOWED_COMMITMENT_TRANSITIONS = {
  active: ['fulfilled', 'overdue', 'cancelled'],
  overdue: ['fulfilled', 'cancelled'],
  fulfilled: ['active'], // Reopening permitted only for HOD / Admin
  cancelled: [] // Strictly terminal
};

/**
 * Formats a Date object, ISO string, or MySQL DATETIME string to MySQL DATETIME format (YYYY-MM-DD HH:MM:SS).
 * Correctly preserves MySQL2 local Date objects without applying unwanted UTC shifts.
 */
export function formatToMysqlDateTime(dateInput) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateInput)) {
    return dateInput;
  }
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (!d || !(d instanceof Date) || isNaN(d.getTime())) {
    throw new ApiError(400, 'Invalid date format provided for deadline.');
  }
  const year = d.getFullYear();
  const month = String(dateInput instanceof Date ? d.getMonth() + 1 : d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dateInput instanceof Date ? d.getDate() : d.getUTCDate()).padStart(2, '0');
  const hours = String(dateInput instanceof Date ? d.getHours() : d.getUTCHours()).padStart(2, '0');
  const minutes = String(dateInput instanceof Date ? d.getMinutes() : d.getUTCMinutes()).padStart(2, '0');
  const seconds = String(dateInput instanceof Date ? d.getSeconds() : d.getUTCSeconds()).padStart(2, '0');
  const yr = dateInput instanceof Date ? d.getFullYear() : d.getUTCFullYear();
  return `${yr}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

export class CommitmentService {
  /**
   * Creates a formal commitment for a complaint within an atomic transaction.
   *
   * @param {number} complaintId - Target complaint ID.
   * @param {object} commitmentData - Validated commitment parameters.
   * @param {object} user - Authenticated user object (id, role, department_id).
   * @param {string|null} ipAddress - Client IP address.
   * @param {object} [dbPool] - Database pool.
   */
  static async createCommitment(complaintId, commitmentData, user, ipAddress = null, dbPool = pool) {
    if (user.role === 'Student') {
      throw ApiError.forbidden('Access denied. Students cannot create commitments.');
    }

    const { required_action, expected_outcome, deadline } = commitmentData;
    const formattedDeadline = formatToMysqlDateTime(deadline);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 1. Inspect and lock target complaint
      const [complaints] = await connection.query(
        `SELECT 
          c.id, 
          c.student_id, 
          c.department_id, 
          c.status,
          ca.assigned_to AS current_assigned_to
         FROM complaints c
         LEFT JOIN complaint_assignments ca 
           ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
         WHERE c.id = ?
         FOR UPDATE`,
        [complaintId]
      );

      if (!complaints || complaints.length === 0) {
        throw ApiError.notFound('Complaint not found.');
      }

      const complaint = complaints[0];

      // 2. Prohibit commitments for closed or rejected complaints
      if (complaint.status === 'rejected' || complaint.status === 'closed') {
        throw ApiError.badRequest('Cannot create commitment for a closed or rejected complaint.');
      }

      // 3. Determine and verify responsible user based on role and authorization
      let targetResponsibleUserId;

      if (isFacultyRole(user.role)) {
        // Staff can only commit for complaints actively assigned to them
        if (complaint.current_assigned_to !== user.id) {
          throw ApiError.forbidden(
            'Access denied. Staff members can only create commitments for complaints actively assigned to them.'
          );
        }

        if (commitmentData.responsible_user_id && commitmentData.responsible_user_id !== user.id) {
          throw ApiError.forbidden('Staff members cannot assign commitments to other users.');
        }

        targetResponsibleUserId = user.id;
      } else if (isHodRole(user.role)) {
        // HOD boundary enforcement: Complaint must belong to HOD's department
        if (complaint.department_id !== user.department_id) {
          throw ApiError.forbidden(
            'Access denied. Department Heads can only create commitments for complaints in their own department.'
          );
        }

        targetResponsibleUserId = commitmentData.responsible_user_id || complaint.current_assigned_to;
        if (!targetResponsibleUserId) {
          throw ApiError.badRequest(
            'Responsible staff member must be specified or complaint must have an assigned staff member.'
          );
        }
      } else if (isSystemAdminRole(user.role)) {
        targetResponsibleUserId = commitmentData.responsible_user_id || complaint.current_assigned_to;
        if (!targetResponsibleUserId) {
          throw ApiError.badRequest(
            'Responsible staff member must be specified or complaint must have an assigned staff member.'
          );
        }
      } else {
        throw ApiError.forbidden('Unauthorized role for commitment creation.');
      }

      // 4. Validate that responsible user is an active Staff member
      const [staffUsers] = await connection.query(
        `SELECT u.id, u.full_name, u.email, u.department_id, u.is_active, r.role_name
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.id = ?`,
        [targetResponsibleUserId]
      );

      if (!staffUsers || staffUsers.length === 0 || !isFacultyRole(staffUsers[0].role_name)) {
        throw ApiError.badRequest('Responsible user must be a registered Staff member.');
      }

      const responsibleUser = staffUsers[0];

      if (!responsibleUser.is_active) {
        throw ApiError.badRequest('Cannot create commitment for an inactive staff member.');
      }

      if (
        isHodRole(user.role) &&
        responsibleUser.department_id &&
        Number(responsibleUser.department_id) !== Number(user.department_id)
      ) {
        throw ApiError.forbidden(
          'Department Heads can only assign commitments to staff within their department.'
        );
      }

      // 5. Determine responsible department ID
      const responsibleDeptId = responsibleUser.department_id || complaint.department_id;
      if (!responsibleDeptId) {
        throw ApiError.badRequest('Responsible department could not be resolved for commitment.');
      }

      // 5b. Faculty commitment deadline must not exceed the HOD-assigned deadline
      if (isFacultyRole(user.role)) {
        const [hodDeadlineRows] = await connection.query(
          `SELECT cm.current_deadline
           FROM commitments cm
           JOIN users u ON cm.created_by = u.id
           JOIN roles r ON u.role_id = r.id
           WHERE cm.complaint_id = ?
             AND cm.status IN ('active', 'overdue')
             AND r.role_name IN ('HOD', 'Department Head', 'Administrator', 'System Admin', 'Management')
           ORDER BY cm.id DESC
           LIMIT 1`,
          [complaintId]
        );
        const hodDeadlineRaw = hodDeadlineRows?.[0]?.current_deadline || null;
        const facultyDeadlineMs = new Date(deadline).getTime();

        if (hodDeadlineRaw) {
          const hodDeadlineMs = new Date(hodDeadlineRaw).getTime();
          if (Number.isNaN(hodDeadlineMs)) {
            throw ApiError.badRequest(
              'HOD-assigned deadline is invalid. Please contact your HOD before creating a commitment.'
            );
          }
          if (facultyDeadlineMs > hodDeadlineMs) {
            throw ApiError.badRequest(
              `Commitment deadline cannot exceed the HOD-assigned deadline (${new Date(hodDeadlineMs).toLocaleString('en-GB')}).`
            );
          }
        } else {
          const maxFallbackDays = 30;
          const maxAllowedMs = Date.now() + maxFallbackDays * 24 * 60 * 60 * 1000;
          if (facultyDeadlineMs > maxAllowedMs) {
            throw ApiError.badRequest(
              `No HOD-assigned deadline was found for this complaint; commitment deadline cannot exceed ${maxFallbackDays} days from now.`
            );
          }
        }
      }

      // 6. Insert commitment preserving original_deadline === current_deadline
      const [insertResult] = await connection.query(
        `INSERT INTO commitments (
          complaint_id,
          responsible_user_id,
          responsible_department_id,
          created_by,
          required_action,
          expected_outcome,
          original_deadline,
          current_deadline,
          status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
        [
          complaintId,
          targetResponsibleUserId,
          responsibleDeptId,
          user.id,
          required_action,
          expected_outcome,
          formattedDeadline,
          formattedDeadline
        ]
      );

      const commitmentId = insertResult.insertId;

      // 7. Write immutable audit log
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'commitment',
        entityId: commitmentId,
        action: 'commitment_created',
        oldValues: null,
        newValues: {
          id: commitmentId,
          complaint_id: complaintId,
          responsible_user_id: targetResponsibleUserId,
          responsible_department_id: responsibleDeptId,
          created_by: user.id,
          required_action,
          expected_outcome,
          original_deadline: formattedDeadline,
          current_deadline: formattedDeadline,
          status: 'active'
        },
        ipAddress
      });

      // Dispatch transactional in-app notifications
      if (complaint.student_id) {
        await NotificationService.createNotification(
          {
            recipient_user_id: complaint.student_id,
            complaint_id: complaintId,
            commitment_id: commitmentId,
            notification_type: 'commitment_created',
            title: 'Formal Commitment Created',
            message: `A formal commitment has been created for your complaint. Deadline: ${formattedDeadline}.`
          },
          connection
        );
      }

      if (targetResponsibleUserId && targetResponsibleUserId !== user.id && targetResponsibleUserId !== complaint.student_id) {
        await NotificationService.createNotification(
          {
            recipient_user_id: targetResponsibleUserId,
            complaint_id: complaintId,
            commitment_id: commitmentId,
            notification_type: 'commitment_created',
            title: 'Commitment Assigned to You',
            message: `You have been assigned responsibility for a commitment on complaint #${complaintId}. Deadline: ${formattedDeadline}.`
          },
          connection
        );
      }

      await connection.commit();

      return {
        id: commitmentId,
        complaint_id: complaintId,
        responsible_user_id: targetResponsibleUserId,
        responsible_department_id: responsibleDeptId,
        created_by: user.id,
        required_action,
        expected_outcome,
        original_deadline: formattedDeadline,
        current_deadline: formattedDeadline,
        status: 'active'
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Retrieves all commitments for a specific complaint with role-based scoping.
   *
   * @param {number} complaintId
   * @param {object} user - Authenticated user.
   * @param {object} [dbPool]
   */
  static async getCommitmentsForComplaint(complaintId, user, dbPool = pool) {
    // 1. Check complaint existence and scoping
    const [complaints] = await dbPool.query(
      `SELECT 
        c.id, 
        c.student_id, 
        c.department_id, 
        ca.assigned_to AS current_assigned_to
       FROM complaints c
       LEFT JOIN complaint_assignments ca 
         ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE c.id = ?`,
      [complaintId]
    );

    if (!complaints || complaints.length === 0) {
      throw ApiError.notFound('Complaint not found.');
    }

    const complaint = complaints[0];

    // Scoping rules
    if (user.role === 'Student') {
      if (complaint.student_id !== user.id) {
        throw ApiError.notFound('Complaint not found.');
      }
    } else if (user.role === 'Staff') {
      if (complaint.current_assigned_to !== user.id) {
        throw ApiError.forbidden('Access denied. You are not assigned to this complaint.');
      }
    } else if (user.role === 'Department Head') {
      if (complaint.department_id !== user.department_id) {
        throw ApiError.forbidden('Access denied. Complaint belongs to another department.');
      }
    }

    // 2. Fetch commitments
    const [commitments] = await dbPool.query(
      `SELECT 
        cm.id,
        cm.complaint_id,
        cm.responsible_user_id,
        ru.full_name AS responsible_user_name,
        ru.email AS responsible_user_email,
        cm.responsible_department_id,
        d.department_name AS responsible_department_name,
        cm.created_by,
        cu.full_name AS created_by_name,
        cm.required_action,
        cm.expected_outcome,
        cm.original_deadline,
        cm.current_deadline,
        cm.status,
        cm.fulfilled_at,
        cm.created_at,
        cm.updated_at
       FROM commitments cm
       JOIN users ru ON cm.responsible_user_id = ru.id
       JOIN departments d ON cm.responsible_department_id = d.id
       JOIN users cu ON cm.created_by = cu.id
       WHERE cm.complaint_id = ?
       ORDER BY cm.created_at DESC`,
      [complaintId]
    );

    return commitments;
  }

  /**
   * Retrieves single commitment details with role-based scoping.
   *
   * @param {number} commitmentId
   * @param {object} user
   * @param {object} [dbPool]
   */
  static async getCommitmentById(commitmentId, user, dbPool = pool) {
    const [rows] = await dbPool.query(
      `SELECT 
        cm.id,
        cm.complaint_id,
        cm.responsible_user_id,
        ru.full_name AS responsible_user_name,
        ru.email AS responsible_user_email,
        cm.responsible_department_id,
        d.department_name AS responsible_department_name,
        cm.created_by,
        cu.full_name AS created_by_name,
        cm.required_action,
        cm.expected_outcome,
        cm.original_deadline,
        cm.current_deadline,
        cm.status,
        cm.fulfilled_at,
        cm.created_at,
        cm.updated_at,
        c.student_id,
        c.department_id AS complaint_department_id,
        ca.assigned_to AS complaint_assigned_to
       FROM commitments cm
       JOIN complaints c ON cm.complaint_id = c.id
       LEFT JOIN complaint_assignments ca 
         ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       JOIN users ru ON cm.responsible_user_id = ru.id
       JOIN departments d ON cm.responsible_department_id = d.id
       JOIN users cu ON cm.created_by = cu.id
       WHERE cm.id = ?`,
      [commitmentId]
    );

    if (!rows || rows.length === 0) {
      throw ApiError.notFound('Commitment not found.');
    }

    const commitment = rows[0];

    // Role-based visibility enforcement
    if (user.role === 'Student') {
      if (commitment.student_id !== user.id) {
        throw ApiError.notFound('Commitment not found.');
      }
    } else if (user.role === 'Staff') {
      if (
        commitment.responsible_user_id !== user.id &&
        commitment.complaint_assigned_to !== user.id
      ) {
        throw ApiError.forbidden('Access denied. You are not authorized to view this commitment.');
      }
    } else if (user.role === 'Department Head') {
      if (
        commitment.responsible_department_id !== user.department_id &&
        commitment.complaint_department_id !== user.department_id
      ) {
        throw ApiError.forbidden(
          'Access denied. Commitment belongs to another department.'
        );
      }
    }

    // Sanitize internal fields from response
    const { student_id, complaint_department_id, complaint_assigned_to, ...commitmentDetails } =
      commitment;

    return commitmentDetails;
  }

  /**
   * Updates commitment status adhering to lifecycle rules.
   * Note: Commitment fulfillment strictly DOES NOT mark complaints resolved or closed.
   *
   * @param {number} commitmentId
   * @param {object} statusData - { status: 'fulfilled' | 'overdue' | 'cancelled' | 'active' }
   * @param {object} user - Authenticated actor
   * @param {string|null} ipAddress
   * @param {object} [dbPool]
   */
  static async updateCommitmentStatus(
    commitmentId,
    statusData,
    user,
    ipAddress = null,
    dbPool = pool
  ) {
    if (user.role === 'Student') {
      throw ApiError.forbidden('Access denied. Students cannot update commitment status.');
    }

    const targetStatus = statusData.status;

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      const [rows] = await connection.query(
        `SELECT 
          cm.id,
          cm.complaint_id,
          cm.responsible_user_id,
          cm.responsible_department_id,
          cm.status,
          cm.original_deadline,
          cm.current_deadline,
          c.student_id,
          c.department_id AS complaint_department_id
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE cm.id = ?
         FOR UPDATE`,
        [commitmentId]
      );

      if (!rows || rows.length === 0) {
        throw ApiError.notFound('Commitment not found.');
      }

      const commitment = rows[0];
      const currentStatus = commitment.status;

      // 1. Authorization check
      if (isFacultyRole(user.role)) {
        if (commitment.responsible_user_id !== user.id) {
          throw ApiError.forbidden(
            'Access denied. Staff members can only update commitments assigned to them.'
          );
        }

        if (targetStatus === 'cancelled') {
          throw ApiError.forbidden(
            'Staff members cannot cancel commitments. Cancellation requires Department Head or Administrator authorization.'
          );
        }

        if (targetStatus === 'active') {
          throw ApiError.forbidden('Staff members cannot reopen commitments.');
        }
      } else if (isHodRole(user.role)) {
        if (
          commitment.responsible_department_id !== user.department_id &&
          commitment.complaint_department_id !== user.department_id
        ) {
          throw ApiError.forbidden(
            'Access denied. Commitment belongs to another department.'
          );
        }
      }

      // If status unchanged, return current
      if (currentStatus === targetStatus) {
        await connection.commit();
        return {
          id: commitment.id,
          status: currentStatus,
          message: 'Status remains unchanged.'
        };
      }

      // 2. Lifecycle validation
      const allowedNext = ALLOWED_COMMITMENT_TRANSITIONS[currentStatus] || [];
      if (!allowedNext.includes(targetStatus)) {
        throw ApiError.badRequest(
          `Invalid commitment status transition from '${currentStatus}' to '${targetStatus}'.`
        );
      }

      // 2b. Reopening reason validation (fulfilled -> active requires non-empty, meaningful reason)
      const reopeningReason = (statusData.reason || statusData.reopening_reason || '').trim();
      if (currentStatus === 'fulfilled' && targetStatus === 'active') {
        if (!reopeningReason || reopeningReason.length < 5) {
          throw ApiError.badRequest(
            'Reopening a fulfilled commitment requires a non-empty, meaningful reason (minimum 5 characters).'
          );
        }
      }

      // 3. Execute update (NEVER modifying original_deadline or current_deadline)
      const isFulfilled = targetStatus === 'fulfilled';
      await connection.query(
        `UPDATE commitments
         SET status = ?,
             fulfilled_at = ${isFulfilled ? 'CURRENT_TIMESTAMP' : 'NULL'}
         WHERE id = ?`,
        [targetStatus, commitmentId]
      );

      // 4. Record audit log with authenticated actor, timestamps, and reason
      const auditAction =
        currentStatus === 'fulfilled' && targetStatus === 'active'
          ? 'commitment_reopened'
          : 'commitment_status_updated';

      const newAuditValues = {
        status: targetStatus,
        fulfilled_at: isFulfilled ? 'CURRENT_TIMESTAMP' : null
      };

      if (reopeningReason) {
        newAuditValues.reason = reopeningReason;
        newAuditValues.reopening_reason = reopeningReason;
      }

      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'commitment',
        entityId: commitmentId,
        action: auditAction,
        oldValues: { status: currentStatus },
        newValues: newAuditValues,
        ipAddress
      });

      // Auto-resolve open/acknowledged escalations when commitment reaches terminal state
      if (['fulfilled', 'cancelled'].includes(targetStatus)) {
        await EscalationService.resolveEscalationsForCommitment(
          connection,
          commitmentId,
          user.id,
          `Commitment marked as '${targetStatus}' by ${user.role}; escalation resolved automatically.`,
          ipAddress
        );
      }

      // Dispatch transactional in-app notifications on terminal status
      if (['fulfilled', 'cancelled'].includes(targetStatus)) {
        if (commitment.student_id && commitment.student_id !== user.id) {
          await NotificationService.createNotification(
            {
              recipient_user_id: commitment.student_id,
              complaint_id: commitment.complaint_id,
              commitment_id: commitmentId,
              notification_type: `commitment_${targetStatus}`,
              title: `Commitment ${targetStatus === 'fulfilled' ? 'Fulfilled' : 'Cancelled'}`,
              message: `The commitment for your complaint has been marked as '${targetStatus}' by ${user.role}.`
            },
            connection
          );
        }

        // Notify relevant HOD
        const targetDeptId = commitment.responsible_department_id || commitment.complaint_department_id;
        if (targetDeptId) {
          const [deptRows] = await connection.query(
            'SELECT department_head_id FROM departments WHERE id = ?',
            [targetDeptId]
          );
          const hodId = deptRows[0]?.department_head_id;
          if (hodId && hodId !== user.id && hodId !== commitment.student_id) {
            await NotificationService.createNotification(
              {
                recipient_user_id: hodId,
                complaint_id: commitment.complaint_id,
                commitment_id: commitmentId,
                notification_type: `commitment_${targetStatus}`,
                title: `Department Commitment ${targetStatus === 'fulfilled' ? 'Fulfilled' : 'Cancelled'}`,
                message: `Commitment #${commitmentId} in your department was marked as '${targetStatus}' by ${user.role}.`
              },
              connection
            );
          }
        }
      }

      await connection.commit();

      return {
        id: commitmentId,
        complaint_id: commitment.complaint_id,
        status: targetStatus,
        fulfilled_at: isFulfilled ? new Date().toISOString() : null,
        original_deadline: commitment.original_deadline,
        current_deadline: commitment.current_deadline,
        reason: reopeningReason || null
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }
}
