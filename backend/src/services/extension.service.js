import pool from '../config/database.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { ApiError } from '../utils/errors.js';
import { isFacultyRole, isHodRole, isSystemAdminRole } from '../utils/roles.js';
import {
  requestExtensionSchema,
  approveExtensionSchema,
  rejectExtensionSchema
} from '../utils/extension-validation.js';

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
    throw ApiError.badRequest('Invalid date format provided for deadline.');
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const seconds = String(d.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
}

/**
 * Parses a Date, ISO string, or MySQL datetime string into epoch milliseconds.
 */
export function parseDateToTime(dateInput) {
  if (typeof dateInput === 'string') {
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateInput)) {
      return new Date(dateInput.replace(' ', 'T')).getTime();
    }
    return new Date(dateInput).getTime();
  }
  if (dateInput instanceof Date) {
    return dateInput.getTime();
  }
  return NaN;
}

export class ExtensionService {
  /**
   * Submits a deadline extension request for an active commitment.
   *
   * @param {number} commitmentId - Target commitment ID.
   * @param {object} requestData - { requested_deadline, reason }.
   * @param {object} user - Authenticated user context (id, role, department_id).
   * @param {string|null} ipAddress - Client IP address.
   * @param {object} [dbPool] - Database connection pool.
   */
  static async requestExtension(commitmentId, requestData, user, ipAddress = null, dbPool = pool) {
    // 1. Role enforcement: Only Staff can submit extension requests
    if (!isFacultyRole(user.role)) {
      throw ApiError.forbidden('Access denied. Only Staff members can submit deadline extension requests.');
    }

    // 2. Validate request payload
    const validated = requestExtensionSchema.parse(requestData);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 3. Lock parent commitment and associated complaint for update
      const [commitments] = await connection.query(
        `SELECT 
          cm.id,
          cm.complaint_id,
          cm.responsible_user_id,
          cm.responsible_department_id,
          cm.original_deadline,
          cm.current_deadline,
          cm.status,
          c.student_id,
          c.department_id AS complaint_department_id
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE cm.id = ?
         FOR UPDATE`,
        [commitmentId]
      );

      if (!commitments || commitments.length === 0) {
        throw ApiError.notFound('Commitment not found.');
      }

      const commitment = commitments[0];

      // 4. Responsibility check: Staff member must be responsible for this commitment
      if (commitment.responsible_user_id !== user.id) {
        throw ApiError.forbidden(
          'Access denied. You can only request deadline extensions for commitments assigned to you.'
        );
      }

      // 5. Status check: Commitment must be active (reject fulfilled or cancelled)
      if (commitment.status !== 'active') {
        throw ApiError.badRequest(
          `Cannot request deadline extension for a commitment with '${commitment.status}' status.`
        );
      }

      // 6. Deadline comparison: requested_deadline must be later than current_deadline (second precision)
      const currentDeadlineSeconds = Math.floor(parseDateToTime(commitment.current_deadline) / 1000);
      const requestedDeadlineSeconds = Math.floor(parseDateToTime(validated.requested_deadline) / 1000);

      if (requestedDeadlineSeconds <= currentDeadlineSeconds) {
        throw ApiError.badRequest(
          'Requested deadline must be later than the current deadline.'
        );
      }

      // 7. Concurrency / Duplicate check: Lock and verify no pending extension exists for this commitment
      const [pendingRows] = await connection.query(
        `SELECT id 
         FROM deadline_extensions 
         WHERE commitment_id = ? AND approval_status = 'pending' 
         FOR UPDATE`,
        [commitmentId]
      );

      if (pendingRows && pendingRows.length > 0) {
        throw ApiError.conflict(
          'A deadline extension request is already pending review for this commitment.'
        );
      }

      // 8. Format deadlines for MySQL insertion
      const previousDeadlineStr = formatToMysqlDateTime(commitment.current_deadline);
      const requestedDeadlineStr = formatToMysqlDateTime(validated.requested_deadline);

      // 9. Insert extension request record
      const [insertResult] = await connection.query(
        `INSERT INTO deadline_extensions (
          commitment_id,
          previous_deadline,
          requested_deadline,
          reason,
          requested_by,
          approval_status
        ) VALUES (?, ?, ?, ?, ?, 'pending')`,
        [
          commitmentId,
          previousDeadlineStr,
          requestedDeadlineStr,
          validated.reason,
          user.id
        ]
      );

      const extensionId = insertResult.insertId;

      // 10. Record immutable audit log event
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'deadline_extension',
        entityId: extensionId,
        action: 'extension_requested',
        oldValues: null,
        newValues: {
          id: extensionId,
          commitment_id: commitmentId,
          previous_deadline: previousDeadlineStr,
          requested_deadline: requestedDeadlineStr,
          reason: validated.reason,
          requested_by: user.id,
          approval_status: 'pending'
        },
        ipAddress
      });

      // Dispatch in-app notification to department HOD
      const targetDeptId = commitment.complaint_department_id || commitment.responsible_department_id;
      if (targetDeptId) {
        const [deptRows] = await connection.query(
          'SELECT department_head_id FROM departments WHERE id = ?',
          [targetDeptId]
        );
        const hodId = deptRows[0]?.department_head_id;
        if (hodId && hodId !== user.id) {
          await NotificationService.createNotification(
            {
              recipient_user_id: hodId,
              complaint_id: commitment.complaint_id,
              commitment_id: commitmentId,
              notification_type: 'extension_requested',
              title: 'Deadline Extension Requested',
              message: `Staff member has requested a deadline extension for commitment #${commitmentId} until ${requestedDeadlineStr}. Reason: ${validated.reason}`
            },
            connection
          );
        }
      }

      await connection.commit();

      return {
        id: extensionId,
        commitment_id: commitmentId,
        previous_deadline: previousDeadlineStr,
        requested_deadline: requestedDeadlineStr,
        reason: validated.reason,
        requested_by: user.id,
        approval_status: 'pending',
        created_at: new Date().toISOString()
      };
    } catch (err) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        // Prevent rollback failure from masking the original database or business error
      }
      throw err;
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * Approves a pending deadline extension request, updating current_deadline.
   *
   * @param {number} extensionId
   * @param {object} reviewData - { remarks }
   * @param {object} user - Authenticated reviewer (HOD or Administrator)
   * @param {string|null} ipAddress
   * @param {object} [dbPool]
   */
  static async approveExtension(extensionId, reviewData = {}, user, ipAddress = null, dbPool = pool) {
    // 1. Role enforcement: Only Department Head and Administrator can approve
    if (!isHodRole(user.role) && !isSystemAdminRole(user.role)) {
      throw ApiError.forbidden(
        'Access denied. Only Department Heads and Administrators can approve extension requests.'
      );
    }

    const validated = approveExtensionSchema.parse(reviewData);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 2. Lock extension record
      const [extensions] = await connection.query(
        `SELECT 
          id,
          commitment_id,
          previous_deadline,
          requested_deadline,
          reason,
          requested_by,
          approved_by,
          approval_status,
          approval_remarks
         FROM deadline_extensions
         WHERE id = ?
         FOR UPDATE`,
        [extensionId]
      );

      if (!extensions || extensions.length === 0) {
        throw ApiError.notFound('Extension request not found.');
      }

      const extension = extensions[0];

      // 3. Status check: Only pending requests can be reviewed
      if (extension.approval_status !== 'pending') {
        throw ApiError.badRequest(
          `Cannot review extension request with status '${extension.approval_status}'. Only pending requests can be approved.`
        );
      }

      // 4. Requester self-approval check: Requester cannot approve their own request
      if (extension.requested_by === user.id) {
        throw ApiError.forbidden(
          'Separation of duties violation: Requesters are strictly prohibited from approving their own extension requests.'
        );
      }

      // 5. Lock parent commitment and complaint
      const [commitments] = await connection.query(
        `SELECT 
          cm.id,
          cm.complaint_id,
          cm.original_deadline,
          cm.current_deadline,
          cm.status,
          cm.responsible_user_id,
          cm.responsible_department_id,
          c.student_id,
          c.department_id AS complaint_department_id
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE cm.id = ?
         FOR UPDATE`,
        [extension.commitment_id]
      );

      if (!commitments || commitments.length === 0) {
        throw ApiError.notFound('Parent commitment not found.');
      }

      const commitment = commitments[0];

      // 6. Department boundary check for Department Heads
      if (isHodRole(user.role)) {
        if (
          commitment.responsible_department_id !== user.department_id &&
          commitment.complaint_department_id !== user.department_id
        ) {
          throw ApiError.forbidden(
            'Access denied. Department Heads can only review extension requests within their department.'
          );
        }
      }

      // 7. Stale deadline verification: commitment.current_deadline must still match extension.previous_deadline
      const currentCommitmentDeadlineStr = formatToMysqlDateTime(commitment.current_deadline);
      const extensionPreviousDeadlineStr = formatToMysqlDateTime(extension.previous_deadline);

      if (currentCommitmentDeadlineStr !== extensionPreviousDeadlineStr) {
        throw ApiError.conflict(
          `Stale extension request: Current commitment deadline (${currentCommitmentDeadlineStr}) no longer matches the previous deadline recorded in this request (${extensionPreviousDeadlineStr}).`
        );
      }

      const requestedDeadlineStr = formatToMysqlDateTime(extension.requested_deadline);

      // 8. Update deadline_extensions record
      await connection.query(
        `UPDATE deadline_extensions
         SET approval_status = 'approved',
             approved_by = ?,
             approval_remarks = ?,
             reviewed_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [user.id, validated.remarks, extensionId]
      );

      // 9. Update commitment current_deadline ONLY (original_deadline is strictly untouched)
      await connection.query(
        `UPDATE commitments
         SET current_deadline = ?
         WHERE id = ?`,
        [requestedDeadlineStr, commitment.id]
      );

      // 10. Record immutable audit log
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'deadline_extension',
        entityId: extensionId,
        action: 'extension_approved',
        oldValues: {
          approval_status: 'pending',
          current_deadline: currentCommitmentDeadlineStr
        },
        newValues: {
          approval_status: 'approved',
          approved_by: user.id,
          approval_remarks: validated.remarks,
          current_deadline: requestedDeadlineStr,
          original_deadline: formatToMysqlDateTime(commitment.original_deadline)
        },
        ipAddress
      });

      // Dispatch in-app notifications on approval
      await NotificationService.createNotification(
        {
          recipient_user_id: extension.requested_by,
          complaint_id: commitment.complaint_id,
          commitment_id: commitment.id,
          notification_type: 'extension_approved',
          title: 'Deadline Extension Approved',
          message: `Your extension request for commitment #${commitment.id} was approved by ${user.role}. New deadline: ${requestedDeadlineStr}.${validated.remarks ? ' Remarks: ' + validated.remarks : ''}`
        },
        connection
      );

      if (commitment.student_id && commitment.student_id !== extension.requested_by) {
        await NotificationService.createNotification(
          {
            recipient_user_id: commitment.student_id,
            complaint_id: commitment.complaint_id,
            commitment_id: commitment.id,
            notification_type: 'extension_approved',
            title: 'Commitment Deadline Extended',
            message: `The deadline for commitment #${commitment.id} has been extended to ${requestedDeadlineStr}.`
          },
          connection
        );
      }

      await connection.commit();

      return {
        id: extensionId,
        commitment_id: commitment.id,
        approval_status: 'approved',
        approved_by: user.id,
        approval_remarks: validated.remarks,
        previous_deadline: currentCommitmentDeadlineStr,
        current_deadline: requestedDeadlineStr,
        original_deadline: formatToMysqlDateTime(commitment.original_deadline)
      };
    } catch (err) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        // Prevent rollback failure from masking the original database or business error
      }
      throw err;
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * Rejects a pending deadline extension request, leaving deadlines untouched.
   *
   * @param {number} extensionId
   * @param {object} reviewData - { remarks }
   * @param {object} user - Authenticated reviewer (HOD or Administrator)
   * @param {string|null} ipAddress
   * @param {object} [dbPool]
   */
  static async rejectExtension(extensionId, reviewData, user, ipAddress = null, dbPool = pool) {
    // 1. Role enforcement: Only Department Head and Administrator can reject
    if (!isHodRole(user.role) && !isSystemAdminRole(user.role)) {
      throw ApiError.forbidden(
        'Access denied. Only Department Heads and Administrators can reject extension requests.'
      );
    }

    const validated = rejectExtensionSchema.parse(reviewData);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 2. Lock extension record
      const [extensions] = await connection.query(
        `SELECT 
          id,
          commitment_id,
          previous_deadline,
          requested_deadline,
          reason,
          requested_by,
          approved_by,
          approval_status,
          approval_remarks
         FROM deadline_extensions
         WHERE id = ?
         FOR UPDATE`,
        [extensionId]
      );

      if (!extensions || extensions.length === 0) {
        throw ApiError.notFound('Extension request not found.');
      }

      const extension = extensions[0];

      // 3. Status check: Only pending requests can be reviewed
      if (extension.approval_status !== 'pending') {
        throw ApiError.badRequest(
          `Cannot review extension request with status '${extension.approval_status}'. Only pending requests can be rejected.`
        );
      }

      // 4. Requester self-review check: Requester cannot reject/review their own request
      if (extension.requested_by === user.id) {
        throw ApiError.forbidden(
          'Separation of duties violation: Requesters are strictly prohibited from reviewing their own extension requests.'
        );
      }

      // 5. Lock parent commitment and complaint
      const [commitments] = await connection.query(
        `SELECT 
          cm.id,
          cm.complaint_id,
          cm.original_deadline,
          cm.current_deadline,
          cm.status,
          cm.responsible_user_id,
          cm.responsible_department_id,
          c.student_id,
          c.department_id AS complaint_department_id
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE cm.id = ?
         FOR UPDATE`,
        [extension.commitment_id]
      );

      if (!commitments || commitments.length === 0) {
        throw ApiError.notFound('Parent commitment not found.');
      }

      const commitment = commitments[0];

      // 6. Department boundary check for Department Heads
      if (isHodRole(user.role)) {
        if (
          commitment.responsible_department_id !== user.department_id &&
          commitment.complaint_department_id !== user.department_id
        ) {
          throw ApiError.forbidden(
            'Access denied. Department Heads can only review extension requests within their department.'
          );
        }
      }

      // 7. Update deadline_extensions record to rejected
      await connection.query(
        `UPDATE deadline_extensions
         SET approval_status = 'rejected',
             approved_by = ?,
             approval_remarks = ?,
             reviewed_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [user.id, validated.remarks, extensionId]
      );

      // Deadlines on commitments are strictly NOT updated

      // 8. Record immutable audit log
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'deadline_extension',
        entityId: extensionId,
        action: 'extension_rejected',
        oldValues: { approval_status: 'pending' },
        newValues: {
          approval_status: 'rejected',
          approved_by: user.id,
          approval_remarks: validated.remarks
        },
        ipAddress
      });

      // Dispatch in-app notifications on rejection
      await NotificationService.createNotification(
        {
          recipient_user_id: extension.requested_by,
          complaint_id: commitment.complaint_id,
          commitment_id: commitment.id,
          notification_type: 'extension_rejected',
          title: 'Deadline Extension Rejected',
          message: `Your extension request for commitment #${commitment.id} was rejected by ${user.role}. Remarks: ${validated.remarks}`
        },
        connection
      );

      if (commitment.student_id && commitment.student_id !== extension.requested_by) {
        await NotificationService.createNotification(
          {
            recipient_user_id: commitment.student_id,
            complaint_id: commitment.complaint_id,
            commitment_id: commitment.id,
            notification_type: 'extension_rejected',
            title: 'Deadline Extension Rejected',
            message: `A requested deadline extension for commitment #${commitment.id} was rejected.`
          },
          connection
        );
      }

      await connection.commit();

      return {
        id: extensionId,
        commitment_id: commitment.id,
        approval_status: 'rejected',
        approved_by: user.id,
        approval_remarks: validated.remarks,
        previous_deadline: formatToMysqlDateTime(extension.previous_deadline),
        current_deadline: formatToMysqlDateTime(commitment.current_deadline),
        original_deadline: formatToMysqlDateTime(commitment.original_deadline)
      };
    } catch (err) {
      try {
        await connection.rollback();
      } catch (rollbackErr) {
        // Prevent rollback failure from masking the original database or business error
      }
      throw err;
    } finally {
      if (connection) {
        connection.release();
      }
    }
  }

  /**
   * Retrieves all extension requests for a commitment with role-based scoping.
   *
   * @param {number} commitmentId
   * @param {object} user - Authenticated user context
   * @param {object} [dbPool]
   */
  static async getExtensionsForCommitment(commitmentId, user, dbPool = pool) {
    // 1. Fetch parent commitment and complaint for authorization
    const [commitments] = await dbPool.query(
      `SELECT 
        cm.id,
        cm.responsible_user_id,
        cm.responsible_department_id,
        c.student_id,
        c.department_id AS complaint_department_id,
        ca.assigned_to AS complaint_assigned_to
       FROM commitments cm
       JOIN complaints c ON cm.complaint_id = c.id
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE cm.id = ?`,
      [commitmentId]
    );

    if (!commitments || commitments.length === 0) {
      throw ApiError.notFound('Commitment not found.');
    }

    const commitment = commitments[0];

    // 2. Role-based scoping
    if (user.role === 'Student') {
      if (commitment.student_id !== user.id) {
        throw ApiError.notFound('Commitment not found.');
      }
    } else if (isFacultyRole(user.role)) {
      if (
        commitment.responsible_user_id !== user.id &&
        commitment.complaint_assigned_to !== user.id
      ) {
        throw ApiError.forbidden('Access denied. You are not authorized to view extensions for this commitment.');
      }
    } else if (isHodRole(user.role)) {
      if (
        commitment.responsible_department_id !== user.department_id &&
        commitment.complaint_department_id !== user.department_id
      ) {
        throw ApiError.forbidden('Access denied. Commitment belongs to another department.');
      }
    }

    // 3. Fetch extensions
    const [rows] = await dbPool.query(
      `SELECT 
        de.id,
        de.commitment_id,
        de.previous_deadline,
        de.requested_deadline,
        de.reason,
        de.requested_by,
        ru.full_name AS requested_by_name,
        de.approved_by,
        au.full_name AS approved_by_name,
        de.approval_status,
        de.approval_remarks,
        de.requested_at,
        de.reviewed_at
       FROM deadline_extensions de
       JOIN users ru ON de.requested_by = ru.id
       LEFT JOIN users au ON de.approved_by = au.id
       WHERE de.commitment_id = ?
       ORDER BY de.requested_at DESC`,
      [commitmentId]
    );

    return rows;
  }

  /**
   * Retrieves review queue of deadline extensions with role-based scoping and filtering.
   * Only Department Heads and Administrators can access. HOD is restricted to their department.
   *
   * @param {object} filters - { status, approval_status, commitment_id, page, limit }
   * @param {object} user - Authenticated user context (role, department_id)
   * @param {object} [dbPool]
   */
  static async getReviewQueue(filters = {}, user, dbPool = pool) {
    if (!isHodRole(user.role) && !isSystemAdminRole(user.role)) {
      throw ApiError.forbidden(
        'Access denied. Only Department Heads and Administrators can view the review queue.'
      );
    }

    const targetStatus = filters.approval_status || filters.status || 'pending';
    const page = Math.max(1, parseInt(filters.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(filters.limit, 10) || 20));
    const offset = (page - 1) * limit;

    const whereClauses = [];
    const queryParams = [];

    // Filter by approval_status
    if (targetStatus && targetStatus !== 'all') {
      whereClauses.push('de.approval_status = ?');
      queryParams.push(targetStatus);
    }

    // Filter by commitment_id
    if (filters.commitment_id) {
      whereClauses.push('de.commitment_id = ?');
      queryParams.push(filters.commitment_id);
    }

    // Department scoping for HOD
    if (user.role === 'Department Head') {
      whereClauses.push('(cm.responsible_department_id = ? OR c.department_id = ?)');
      queryParams.push(user.department_id, user.department_id);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Total count query
    const [countRows] = await dbPool.query(
      `SELECT COUNT(de.id) AS total
       FROM deadline_extensions de
       JOIN commitments cm ON de.commitment_id = cm.id
       JOIN complaints c ON cm.complaint_id = c.id
       ${whereSql}`,
      queryParams
    );
    const total = countRows[0]?.total || 0;

    // Data query
    const [rows] = await dbPool.query(
      `SELECT 
        de.id,
        de.commitment_id,
        cm.complaint_id,
        c.complaint_code,
        c.title AS complaint_title,
        cm.responsible_user_id,
        ru.full_name AS responsible_user_name,
        cm.responsible_department_id,
        d.department_name AS responsible_department_name,
        de.previous_deadline,
        de.requested_deadline,
        de.reason,
        de.requested_by,
        rq.full_name AS requested_by_name,
        rq.email AS requested_by_email,
        de.approved_by,
        au.full_name AS approved_by_name,
        de.approval_status,
        de.approval_remarks,
        de.requested_at,
        de.reviewed_at
       FROM deadline_extensions de
       JOIN commitments cm ON de.commitment_id = cm.id
       JOIN complaints c ON cm.complaint_id = c.id
       JOIN users ru ON cm.responsible_user_id = ru.id
       JOIN departments d ON cm.responsible_department_id = d.id
       JOIN users rq ON de.requested_by = rq.id
       LEFT JOIN users au ON de.approved_by = au.id
       ${whereSql}
       ORDER BY de.requested_at DESC
       LIMIT ? OFFSET ?`,
      [...queryParams, limit, offset]
    );

    return {
      extensions: rows,
      pagination: {
        total,
        page,
        limit,
        total_pages: Math.ceil(total / limit) || 1
      }
    };
  }

  /**
   * Retrieves single extension details with role-based scoping and sanitization.
   *
   * @param {number} extensionId
   * @param {object} user - Authenticated user context
   * @param {object} [dbPool]
   */
  static async getExtensionById(extensionId, user, dbPool = pool) {
    const [rows] = await dbPool.query(
      `SELECT 
        de.id,
        de.commitment_id,
        cm.complaint_id,
        c.complaint_code,
        c.title AS complaint_title,
        c.student_id,
        cm.responsible_user_id,
        ru.full_name AS responsible_user_name,
        cm.responsible_department_id,
        d.department_name AS responsible_department_name,
        c.department_id AS complaint_department_id,
        ca.assigned_to AS complaint_assigned_to,
        de.previous_deadline,
        de.requested_deadline,
        de.reason,
        de.requested_by,
        rq.full_name AS requested_by_name,
        rq.email AS requested_by_email,
        de.approved_by,
        au.full_name AS approved_by_name,
        de.approval_status,
        de.approval_remarks,
        de.requested_at,
        de.reviewed_at
       FROM deadline_extensions de
       JOIN commitments cm ON de.commitment_id = cm.id
       JOIN complaints c ON cm.complaint_id = c.id
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       JOIN users ru ON cm.responsible_user_id = ru.id
       JOIN departments d ON cm.responsible_department_id = d.id
       JOIN users rq ON de.requested_by = rq.id
       LEFT JOIN users au ON de.approved_by = au.id
       WHERE de.id = ?`,
      [extensionId]
    );

    if (!rows || rows.length === 0) {
      throw ApiError.notFound('Extension request not found.');
    }

    const row = rows[0];

    // Privacy & Scoping Rules
    if (user.role === 'Student') {
      if (row.student_id !== user.id) {
        throw ApiError.notFound('Extension request not found.');
      }
    } else if (isFacultyRole(user.role)) {
      if (
        row.responsible_user_id !== user.id &&
        row.complaint_assigned_to !== user.id &&
        row.requested_by !== user.id
      ) {
        throw ApiError.forbidden('Access denied. You are not authorized to view this extension request.');
      }
    } else if (isHodRole(user.role)) {
      if (
        row.responsible_department_id !== user.department_id &&
        row.complaint_department_id !== user.department_id
      ) {
        throw ApiError.forbidden('Access denied. Extension request belongs to another department.');
      }
    }

    // Exclude internal control fields from client response
    const {
      student_id,
      complaint_department_id,
      complaint_assigned_to,
      ...extensionDetails
    } = row;

    return extensionDetails;
  }
}
