import pool from '../config/database.js';
import { generateComplaintCode } from '../utils/complaint-code.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { ApiError } from '../utils/errors.js';

/**
 * Transparent default priority mapping based on submitted severity.
 */
export const SEVERITY_PRIORITY_MAP = {
  low: { score: 25.0, level: 'low' },
  medium: { score: 50.0, level: 'medium' },
  high: { score: 75.0, level: 'high' },
  critical: { score: 95.0, level: 'urgent' }
};

/**
 * Explicit allowed status transition matrix with authorized roles.
 */
export const ALLOWED_TRANSITIONS = {
  submitted: {
    under_review: ['Department Head', 'Administrator'],
    assigned: ['Department Head', 'Administrator'],
    rejected: ['Department Head', 'Administrator']
  },
  under_review: {
    assigned: ['Department Head', 'Administrator'],
    rejected: ['Department Head', 'Administrator']
  },
  assigned: {
    in_progress: ['Staff', 'Department Head', 'Administrator'],
    under_review: ['Department Head', 'Administrator'],
    rejected: ['Department Head', 'Administrator']
  },
  in_progress: {
    under_review: ['Department Head', 'Administrator']
  },
  awaiting_verification: {
    // Normal resolution belongs to the student verification workflow in Task 6+.
    // Direct transition to resolved/closed is prohibited for all roles here.
    reopened: ['Department Head', 'Administrator'],
    under_review: ['Department Head', 'Administrator']
  },
  reopened: {
    in_progress: ['Staff', 'Department Head', 'Administrator'],
    assigned: ['Department Head', 'Administrator'],
    under_review: ['Department Head', 'Administrator']
  },
  rejected: {
    under_review: ['Administrator']
  },
  resolved: {
    reopened: ['Department Head', 'Administrator']
  },
  closed: {}
};

export class ComplaintService {
  /**
   * Submits a new complaint for an authenticated student within a database transaction.
   *
   * @param {number} studentId - Authenticated student user ID.
   * @param {object} complaintData - Validated complaint fields.
   * @param {string|null} ipAddress - Request IP.
   * @param {object} [dbPool] - Database pool.
   */
  static async createComplaint(studentId, complaintData, ipAddress = null, dbPool = pool) {
    const { title, description, category_id, department_id, location, severity } = complaintData;

    // 1. Verify Category exists and is active
    const [categories] = await dbPool.query(
      'SELECT id, category_name FROM categories WHERE id = ? AND is_active = TRUE LIMIT 1',
      [category_id]
    );
    if (!categories || categories.length === 0) {
      throw new ApiError(400, 'The selected complaint category does not exist or is inactive.');
    }
    const categoryName = categories[0].category_name;

    // 2. If department_id is supplied, verify it exists and is active
    let validatedDeptId = null;
    let departmentName = null;
    if (department_id) {
      const [departments] = await dbPool.query(
        'SELECT id, department_name FROM departments WHERE id = ? AND is_active = TRUE LIMIT 1',
        [department_id]
      );
      if (!departments || departments.length === 0) {
        throw new ApiError(400, 'The selected department does not exist or is inactive.');
      }
      validatedDeptId = departments[0].id;
      departmentName = departments[0].department_name;
    }

    // 3. Determine priority score and priority level from severity
    const priority = SEVERITY_PRIORITY_MAP[severity] || SEVERITY_PRIORITY_MAP.medium;

    // 4. Execute creation within a database transaction (with collision retry)
    const connection = await dbPool.getConnection();
    let complaintCode;
    let complaintId;
    const maxRetries = 5;

    try {
      await connection.beginTransaction();

      let inserted = false;
      let attempts = 0;

      while (!inserted && attempts < maxRetries) {
        attempts++;
        complaintCode = generateComplaintCode();

        try {
          const [insertResult] = await connection.query(
            `INSERT INTO complaints 
              (complaint_code, student_id, category_id, department_id, title, description, location, severity, priority_score, priority_level, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            [
              complaintCode,
              studentId,
              category_id,
              validatedDeptId,
              title.trim(),
              description.trim(),
              location.trim(),
              severity,
              priority.score,
              priority.level
            ]
          );

          complaintId = insertResult.insertId;
          inserted = true;
        } catch (insertErr) {
          if ((insertErr.code === 'ER_DUP_ENTRY' || insertErr.errno === 1062) && attempts < maxRetries) {
            continue; // Retry with a newly generated code
          }
          throw insertErr;
        }
      }

      if (!inserted) {
        throw new ApiError(500, 'Failed to generate a unique complaint reference code. Please retry.');
      }

      // 5. Record initial status history entry
      await connection.query(
        `INSERT INTO complaint_status_history 
          (complaint_id, previous_status, new_status, changed_by, remarks, changed_at)
         VALUES (?, NULL, 'submitted', ?, 'Initial complaint submission by student', CURRENT_TIMESTAMP)`,
        [complaintId, studentId]
      );

      // 6. Record audit event
      await AuditService.logEvent(connection, {
        actorUserId: studentId,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'complaint_created',
        newValues: {
          complaint_code: complaintCode,
          title: title.trim(),
          category_id,
          department_id: validatedDeptId,
          severity,
          priority_score: priority.score,
          priority_level: priority.level
        },
        ipAddress
      });

      // 7. Dispatch transactional in-app notifications
      await NotificationService.createNotification(
        {
          recipient_user_id: studentId,
          complaint_id: complaintId,
          notification_type: 'complaint_submitted',
          title: 'Complaint Submitted Successfully',
          message: `Your complaint "${title.trim()}" has been submitted with reference code ${complaintCode}.`
        },
        connection
      );

      if (validatedDeptId) {
        const [deptRows] = await connection.query(
          'SELECT department_head_id FROM departments WHERE id = ?',
          [validatedDeptId]
        );
        const hodId = deptRows[0]?.department_head_id;
        if (hodId && hodId !== studentId) {
          await NotificationService.createNotification(
            {
              recipient_user_id: hodId,
              complaint_id: complaintId,
              notification_type: 'complaint_submitted',
              title: 'New Departmental Complaint',
              message: `A new complaint (${complaintCode}) has been submitted to your department: "${title.trim()}".`
            },
            connection
          );
        }
      }

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    return {
      id: complaintId,
      complaint_code: complaintCode,
      student_id: studentId,
      title: title.trim(),
      description: description.trim(),
      category_id,
      category_name: categoryName,
      department_id: validatedDeptId,
      department_name: departmentName,
      location: location.trim(),
      severity,
      priority_score: priority.score,
      priority_level: priority.level,
      status: 'submitted',
      created_at: new Date()
    };
  }

  /**
   * Retrieves a paginated list of complaints scoped strictly by the authenticated user's role.
   *
   * @param {object} user - Authenticated user context.
   * @param {object} queryParams - Filters and pagination parameters.
   * @param {object} [dbPool] - Database pool.
   */
  static async getComplaints(user, queryParams, dbPool = pool) {
    const { page = 1, limit = 10, status, category_id, department_id, search } = queryParams;
    const offset = (page - 1) * limit;

    const whereClauses = [];
    const queryParamsList = [];
    let joinAssignments = '';

    // 1. Role-based scoping
    if (user.role === 'Student') {
      whereClauses.push('c.student_id = ?');
      queryParamsList.push(user.id);
    } else if (user.role === 'Staff') {
      joinAssignments = 'JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL';
      whereClauses.push('ca.assigned_to = ?');
      queryParamsList.push(user.id);
    } else if (user.role === 'Department Head') {
      if (!user.department_id) {
        throw new ApiError(403, 'Department Head account is not associated with any department.');
      }
      whereClauses.push('c.department_id = ?');
      queryParamsList.push(user.department_id);
    } else if (user.role === 'Administrator') {
      // Administrator has global visibility across all departments
      if (department_id) {
        whereClauses.push('c.department_id = ?');
        queryParamsList.push(department_id);
      }
    } else {
      throw new ApiError(403, 'Unauthorized role for accessing complaints.');
    }

    // 2. Additional filters
    if (status) {
      whereClauses.push('c.status = ?');
      queryParamsList.push(status);
    }
    if (category_id) {
      whereClauses.push('c.category_id = ?');
      queryParamsList.push(category_id);
    }
    if (department_id && user.role !== 'Administrator') {
      whereClauses.push('c.department_id = ?');
      queryParamsList.push(department_id);
    }
    if (search && search.trim() !== '') {
      const searchPattern = `%${search.trim()}%`;
      whereClauses.push('(c.complaint_code LIKE ? OR c.title LIKE ? OR c.location LIKE ?)');
      queryParamsList.push(searchPattern, searchPattern, searchPattern);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // 3. Count total matching records
    const countSql = `
      SELECT COUNT(DISTINCT c.id) AS totalCount
      FROM complaints c
      ${joinAssignments}
      ${whereSql}
    `;
    const [countResult] = await dbPool.query(countSql, queryParamsList);
    const total = countResult && countResult.length > 0 ? Number(countResult[0].totalCount) : 0;

    // 4. Fetch page records
    const selectSql = `
      SELECT 
        c.id,
        c.complaint_code,
        c.student_id,
        c.category_id,
        cat.category_name,
        c.department_id,
        dept.department_name,
        c.title,
        c.location,
        c.severity,
        c.priority_score,
        c.priority_level,
        c.status,
        c.created_at,
        c.updated_at,
        c.closed_at,
        u.student_identifier,
        active_assignee.assigned_to AS current_assigned_to,
        staff_user.full_name AS current_assigned_staff_name
      FROM complaints c
      ${joinAssignments}
      JOIN categories cat ON c.category_id = cat.id
      LEFT JOIN departments dept ON c.department_id = dept.id
      JOIN users u ON c.student_id = u.id
      LEFT JOIN complaint_assignments active_assignee ON c.id = active_assignee.complaint_id AND active_assignee.unassigned_at IS NULL
      LEFT JOIN users staff_user ON active_assignee.assigned_to = staff_user.id
      ${whereSql}
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `;

    const [rows] = await dbPool.query(selectSql, [...queryParamsList, Number(limit), Number(offset)]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      complaints: rows,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages,
        hasNextPage: Number(page) < totalPages,
        hasPrevPage: Number(page) > 1
      }
    };
  }

  /**
   * Retrieves single complaint details, enforcing strict role and ownership visibility.
   *
   * @param {number} complaintId
   * @param {object} user - Authenticated user context.
   * @param {object} [dbPool] - Database pool.
   */
  static async getComplaintById(complaintId, user, dbPool = pool) {
    const [complaints] = await dbPool.query(
      `SELECT 
        c.id,
        c.complaint_code,
        c.student_id,
        c.category_id,
        cat.category_name,
        c.department_id,
        dept.department_name,
        c.title,
        c.description,
        c.location,
        c.severity,
        c.priority_score,
        c.priority_level,
        c.status,
        c.created_at,
        c.updated_at,
        c.closed_at,
        u.full_name AS student_name,
        u.student_identifier,
        u.email AS student_email,
        ca.assigned_to AS current_assigned_to,
        staff.full_name AS current_assigned_staff_name,
        ca.assigned_at AS current_assigned_at,
        ca.assignment_notes AS current_assignment_notes
      FROM complaints c
      JOIN categories cat ON c.category_id = cat.id
      LEFT JOIN departments dept ON c.department_id = dept.id
      JOIN users u ON c.student_id = u.id
      LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
      LEFT JOIN users staff ON ca.assigned_to = staff.id
      WHERE c.id = ?
      LIMIT 1`,
      [complaintId]
    );

    if (!complaints || complaints.length === 0) {
      throw new ApiError(404, 'Complaint not found.');
    }

    const complaint = complaints[0];

    // Ownership & visibility enforcement
    if (user.role === 'Student') {
      if (complaint.student_id !== user.id) {
        // Return 404 to avoid leaking existence of another student's complaint
        throw new ApiError(404, 'Complaint not found.');
      }
    } else if (user.role === 'Staff') {
      if (complaint.current_assigned_to !== user.id) {
        throw new ApiError(404, 'Complaint not found or not assigned to you.');
      }
    } else if (user.role === 'Department Head') {
      if (!user.department_id || complaint.department_id !== user.department_id) {
        throw new ApiError(404, 'Complaint not found in your department.');
      }
    } else if (user.role !== 'Administrator') {
      throw new ApiError(403, 'Access denied.');
    }

    // Fetch chronological status history
    const [statusHistory] = await dbPool.query(
      `SELECT 
        sh.id,
        sh.previous_status,
        sh.new_status,
        sh.remarks,
        sh.changed_at,
        actor.full_name AS changed_by_name,
        r.role_name AS changed_by_role
       FROM complaint_status_history sh
       LEFT JOIN users actor ON sh.changed_by = actor.id
       LEFT JOIN roles r ON actor.role_id = r.id
       WHERE sh.complaint_id = ?
       ORDER BY sh.changed_at ASC`,
      [complaintId]
    );

    // Fetch assignment history
    const [assignmentHistory] = await dbPool.query(
      `SELECT 
        ca.id,
        ca.assigned_at,
        ca.unassigned_at,
        ca.assignment_notes,
        assignee.full_name AS assigned_to_name,
        assigner.full_name AS assigned_by_name,
        dept.department_name
       FROM complaint_assignments ca
       JOIN users assignee ON ca.assigned_to = assignee.id
       JOIN users assigner ON ca.assigned_by = assigner.id
       JOIN departments dept ON ca.department_id = dept.id
       WHERE ca.complaint_id = ?
       ORDER BY ca.assigned_at ASC`,
      [complaintId]
    );

    return {
      ...complaint,
      status_history: statusHistory,
      assignment_history: assignmentHistory
    };
  }

  /**
   * Assigns or reassigns a complaint to a staff member within a transaction.
   * Only Administrator and Department Head can execute assignments.
   *
   * @param {number} complaintId
   * @param {object} assignData - { assigned_to, department_id?, assignment_notes? }
   * @param {object} user - Authenticated authority.
   * @param {string|null} ipAddress
   * @param {object} [dbPool]
   */
  static async assignComplaint(complaintId, assignData, user, ipAddress = null, dbPool = pool) {
    const { assigned_to, department_id, assignment_notes } = assignData;

    // 1. Fetch the complaint
    const [complaints] = await dbPool.query(
      'SELECT id, complaint_code, student_id, title, department_id, status FROM complaints WHERE id = ? LIMIT 1',
      [complaintId]
    );
    if (!complaints || complaints.length === 0) {
      throw new ApiError(404, 'Complaint not found.');
    }
    const complaint = complaints[0];

    // 2. Fetch the target staff user
    const [staffUsers] = await dbPool.query(
      `SELECT u.id, u.full_name, u.department_id, u.is_active, r.role_name AS role
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = ?
       LIMIT 1`,
      [assigned_to]
    );
    if (!staffUsers || staffUsers.length === 0) {
      throw new ApiError(400, 'Assigned user does not exist.');
    }
    const staff = staffUsers[0];

    if (!staff.is_active) {
      throw new ApiError(400, 'Cannot assign complaint to an inactive user.');
    }
    if (staff.role !== 'Staff' && staff.role !== 'Department Head') {
      throw new ApiError(400, 'Complaints can only be assigned to Staff or Department Head personnel.');
    }

    // 3. Department Head boundary checks
    let effectiveDeptId = department_id || staff.department_id || complaint.department_id;

    if (user.role === 'Department Head') {
      if (!user.department_id) {
        throw new ApiError(403, 'Department Head account is not associated with any department.');
      }
      if (department_id && department_id !== user.department_id) {
        throw new ApiError(403, 'Department Heads cannot assign complaints to other departments.');
      }
      if (complaint.department_id && complaint.department_id !== user.department_id) {
        throw new ApiError(403, 'Department Heads can only assign complaints routed to their own department.');
      }
      if (!staff.department_id || staff.department_id !== user.department_id) {
        throw new ApiError(403, 'Department Heads can only assign staff within their own department.');
      }
      effectiveDeptId = user.department_id;
    }

    if (!effectiveDeptId) {
      throw new ApiError(400, 'A department must be assigned to the complaint.');
    }

    // 4. Execute assignment within a database transaction
    const connection = await dbPool.getConnection();
    let wasReassigned = false;

    try {
      await connection.beginTransaction();

      // Check for current active assignment
      const [activeAssignments] = await connection.query(
        'SELECT id, assigned_to FROM complaint_assignments WHERE complaint_id = ? AND unassigned_at IS NULL LIMIT 1',
        [complaintId]
      );

      if (activeAssignments && activeAssignments.length > 0) {
        wasReassigned = true;
        // Close prior assignment
        await connection.query(
          'UPDATE complaint_assignments SET unassigned_at = CURRENT_TIMESTAMP WHERE id = ?',
          [activeAssignments[0].id]
        );
      }

      // Record new assignment
      await connection.query(
        `INSERT INTO complaint_assignments 
          (complaint_id, assigned_to, assigned_by, department_id, assignment_notes, assigned_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [complaintId, assigned_to, user.id, effectiveDeptId, assignment_notes ? assignment_notes.trim() : null]
      );

      // Transition status to 'assigned' if currently 'submitted' or 'under_review'
      let newStatus = complaint.status;
      if (complaint.status === 'submitted' || complaint.status === 'under_review') {
        newStatus = 'assigned';
        await connection.query(
          `UPDATE complaints 
           SET status = 'assigned', department_id = ?, updated_at = CURRENT_TIMESTAMP 
           WHERE id = ?`,
          [effectiveDeptId, complaintId]
        );

        // Record status history transition
        await connection.query(
          `INSERT INTO complaint_status_history 
            (complaint_id, previous_status, new_status, changed_by, remarks, changed_at)
           VALUES (?, ?, 'assigned', ?, ?, CURRENT_TIMESTAMP)`,
          [
            complaintId,
            complaint.status,
            user.id,
            `Assigned to ${staff.full_name} (${staff.role}) by ${user.role}`
          ]
        );
      } else {
        // Just update department if needed
        await connection.query(
          `UPDATE complaints SET department_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [effectiveDeptId, complaintId]
        );
      }

      // Audit log
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: wasReassigned ? 'complaint_reassigned' : 'complaint_assigned',
        oldValues: activeAssignments && activeAssignments.length > 0 ? { assigned_to: activeAssignments[0].assigned_to } : null,
        newValues: {
          assigned_to,
          assigned_to_name: staff.full_name,
          department_id: effectiveDeptId,
          status: newStatus
        },
        ipAddress
      });

      // Dispatch transactional in-app notifications
      const assignedStaffId = assigned_to;
      const studentOwnerId = complaint.student_id;
      const prevAssigneeId = activeAssignments && activeAssignments.length > 0 ? activeAssignments[0].assigned_to : null;

      // 1. Notify newly assigned staff
      await NotificationService.createNotification(
        {
          recipient_user_id: assignedStaffId,
          complaint_id: complaintId,
          notification_type: 'complaint_assigned',
          title: 'New Complaint Assigned',
          message: `Complaint ${complaint.complaint_code} ("${complaint.title || 'Untitled'}") has been assigned to you.`
        },
        connection
      );

      // 2. Notify student owner
      if (studentOwnerId && studentOwnerId !== assignedStaffId) {
        await NotificationService.createNotification(
          {
            recipient_user_id: studentOwnerId,
            complaint_id: complaintId,
            notification_type: wasReassigned ? 'complaint_reassigned' : 'complaint_assigned',
            title: wasReassigned ? 'Complaint Reassigned' : 'Complaint Assigned to Staff',
            message: wasReassigned
              ? `Your complaint ${complaint.complaint_code} has been reassigned to ${staff.full_name}.`
              : `Your complaint ${complaint.complaint_code} has been assigned to ${staff.full_name}.`
          },
          connection
        );
      }

      // 3. Notify outgoing staff on reassignment
      if (wasReassigned && prevAssigneeId && prevAssigneeId !== assignedStaffId) {
        await NotificationService.createNotification(
          {
            recipient_user_id: prevAssigneeId,
            complaint_id: complaintId,
            notification_type: 'complaint_reassigned',
            title: 'Complaint Reassigned to Another Staff',
            message: `Complaint ${complaint.complaint_code} previously assigned to you has been reassigned to ${staff.full_name}.`
          },
          connection
        );
      }

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    return {
      complaint_id: complaintId,
      assigned_to,
      assigned_to_name: staff.full_name,
      department_id: effectiveDeptId,
      status: wasReassigned ? complaint.status : 'assigned',
      is_reassignment: wasReassigned
    };
  }

  /**
   * Transitions complaint status validating against the allowed transition matrix.
   *
   * @param {number} complaintId
   * @param {object} transitionData - { status: targetStatus, remarks }
   * @param {object} user - Authenticated user context.
   * @param {string|null} ipAddress
   * @param {object} [dbPool]
   */
  static async updateComplaintStatus(complaintId, transitionData, user, ipAddress = null, dbPool = pool) {
    const { status: targetStatus, remarks } = transitionData;

    // 1. Fetch complaint with current active assignment
    const [complaints] = await dbPool.query(
      `SELECT 
        c.id, 
        c.complaint_code, 
        c.student_id,
        c.status, 
        c.department_id, 
        ca.assigned_to AS current_assigned_to
       FROM complaints c
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE c.id = ?
       LIMIT 1`,
      [complaintId]
    );

    if (!complaints || complaints.length === 0) {
      throw new ApiError(404, 'Complaint not found.');
    }
    const complaint = complaints[0];
    const currentStatus = complaint.status;

    if (currentStatus === targetStatus) {
      throw new ApiError(400, `Complaint is already in '${targetStatus}' status.`);
    }

    // Direct resolution or closure is strictly prohibited (reserved for student verification workflow)
    if (targetStatus === 'resolved' || targetStatus === 'closed') {
      throw new ApiError(
        400,
        `Cannot directly mark complaint '${targetStatus}'. Direct resolution and closure are prohibited without the student resolution-verification workflow.`
      );
    }

    // 2. Validate transition against matrix
    const allowedFromCurrent = ALLOWED_TRANSITIONS[currentStatus];
    if (!allowedFromCurrent || !allowedFromCurrent[targetStatus]) {
      const extraHint = targetStatus === 'awaiting_verification'
        ? " Direct transition to 'awaiting_verification' is prohibited. Complaints can only enter awaiting_verification through formal resolution submission with evidence."
        : '';
      throw new ApiError(
        400,
        `Invalid status transition from '${currentStatus}' to '${targetStatus}'.${extraHint}`
      );
    }

    const authorizedRoles = allowedFromCurrent[targetStatus];
    if (!authorizedRoles.includes(user.role)) {
      throw new ApiError(
        403,
        `Access denied. Role '${user.role}' is not authorized to transition complaints from '${currentStatus}' to '${targetStatus}'.`
      );
    }

    // 3. Department & assignment scope verification
    if (user.role === 'Staff') {
      if (complaint.current_assigned_to !== user.id) {
        throw new ApiError(403, 'Staff members can only update status for complaints currently assigned to them.');
      }
    } else if (user.role === 'Department Head') {
      if (!user.department_id || complaint.department_id !== user.department_id) {
        throw new ApiError(403, 'Department Heads can only update complaints within their own department.');
      }
    }

    // 4. Execute status update within a database transaction
    const connection = await dbPool.getConnection();

    try {
      await connection.beginTransaction();

      const closedAtClause = ['resolved', 'closed', 'rejected'].includes(targetStatus)
        ? 'CURRENT_TIMESTAMP'
        : 'NULL';

      await connection.query(
        `UPDATE complaints 
         SET status = ?, closed_at = ${closedAtClause}, updated_at = CURRENT_TIMESTAMP 
         WHERE id = ?`,
        [targetStatus, complaintId]
      );

      // Record in status history
      await connection.query(
        `INSERT INTO complaint_status_history 
          (complaint_id, previous_status, new_status, changed_by, remarks, changed_at)
         VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [complaintId, currentStatus, targetStatus, user.id, remarks ? remarks.trim() : null]
      );

      // Record in audit log
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'status_transition',
        oldValues: { status: currentStatus },
        newValues: { status: targetStatus, remarks: remarks ? remarks.trim() : null },
        ipAddress
      });

      // Dispatch transactional in-app notifications
      if (complaint.student_id && complaint.student_id !== user.id) {
        await NotificationService.createNotification(
          {
            recipient_user_id: complaint.student_id,
            complaint_id: complaintId,
            notification_type: 'complaint_status_updated',
            title: 'Complaint Status Updated',
            message: `Your complaint ${complaint.complaint_code} status was updated to '${targetStatus}'.${remarks ? ' Remarks: ' + remarks.trim() : ''}`
          },
          connection
        );
      }

      if (
        complaint.current_assigned_to &&
        complaint.current_assigned_to !== user.id &&
        complaint.current_assigned_to !== complaint.student_id
      ) {
        await NotificationService.createNotification(
          {
            recipient_user_id: complaint.current_assigned_to,
            complaint_id: complaintId,
            notification_type: 'complaint_status_updated',
            title: 'Assigned Complaint Status Updated',
            message: `Complaint ${complaint.complaint_code} assigned to you was updated to '${targetStatus}' by ${user.role}.`
          },
          connection
        );
      }

      await connection.commit();
    } catch (txError) {
      await connection.rollback();
      throw txError;
    } finally {
      connection.release();
    }

    return {
      complaint_id: complaintId,
      complaint_code: complaint.complaint_code,
      previous_status: currentStatus,
      new_status: targetStatus,
      changed_by: user.id,
      remarks: remarks ? remarks.trim() : null
    };
  }
}
