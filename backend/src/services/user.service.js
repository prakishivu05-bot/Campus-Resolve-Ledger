import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';

export class UserService {
  static _formatUser(row) {
    return {
      id: row.id,
      full_name: row.full_name,
      email: row.email,
      role: row.role,
      department_id: row.department_id,
      department_name:
        row.department_name || (row.role === 'Staff' && !row.department_id ? 'Unassigned Department' : null),
      student_identifier: row.student_identifier,
      phone: row.phone,
      is_active: Boolean(row.is_active),
      approval_status: row.approval_status || 'approved',
      approved_at: row.approved_at || null,
      approval_remarks: row.approval_remarks || null,
      email_verified_at: row.email_verified_at,
      created_at: row.created_at,
      updated_at: row.updated_at
    };
  }

  static async listUsers(query, dbPool = pool) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];

    if (query.search) {
      conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR u.student_identifier LIKE ?)');
      const term = `%${query.search}%`;
      params.push(term, term, term);
    }

    if (query.role) {
      const roleAliases = {
        Staff: ['Staff', 'Faculty'],
        Faculty: ['Staff', 'Faculty'],
        'Department Head': ['Department Head', 'HOD'],
        HOD: ['Department Head', 'HOD'],
        Administrator: ['Administrator', 'System Admin'],
        'System Admin': ['Administrator', 'System Admin']
      };
      const matchedRoles = roleAliases[query.role];
      if (matchedRoles) {
        conditions.push(`r.role_name IN (${matchedRoles.map(() => '?').join(', ')})`);
        params.push(...matchedRoles);
      } else {
        conditions.push('r.role_name = ?');
        params.push(query.role);
      }
    }

    if (query.privileged_only === 'true') {
      conditions.push("r.role_name IN ('Faculty Admin', 'HOD', 'Department Head', 'Management')");
    }

    if (query.approval_status) {
      conditions.push('u.approval_status = ?');
      params.push(query.approval_status);
    }

    if (query.department_id !== undefined) {
      if (query.department_id === 'unassigned') {
        conditions.push('u.department_id IS NULL');
      } else {
        conditions.push('u.department_id = ?');
        params.push(Number(query.department_id));
      }
    }

    if (query.is_active !== undefined) {
      conditions.push('u.is_active = ?');
      params.push(query.is_active === 'true' ? 1 : 0);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [[countRow]] = await dbPool.query(
      `SELECT COUNT(*) AS total
       FROM users u
       JOIN roles r ON u.role_id = r.id
       ${whereClause}`,
      params
    );

    const total = Number(countRow.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await dbPool.query(
      `SELECT
        u.id,
        u.full_name,
        u.email,
        r.role_name AS role,
        u.department_id,
        d.department_name,
        u.student_identifier,
        u.phone,
        u.is_active,
        u.approval_status,
        u.approved_at,
        u.approval_remarks,
        u.email_verified_at,
        u.created_at,
        u.updated_at
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       ${whereClause}
       ORDER BY u.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return {
      users: rows.map((r) => this._formatUser(r)),
      pagination: {
        total,
        page,
        limit,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1
      }
    };
  }

  static async _getStaffActiveResponsibilities(connectionOrPool, staffUserId) {
    const [[assignmentsRow]] = await connectionOrPool.query(
      `SELECT COUNT(*) AS count
       FROM complaint_assignments ca
       JOIN complaints c ON ca.complaint_id = c.id
       WHERE ca.assigned_to = ?
         AND ca.unassigned_at IS NULL
         AND c.status NOT IN ('resolved', 'closed')`,
      [staffUserId]
    );

    const [[commitmentsRow]] = await connectionOrPool.query(
      `SELECT COUNT(*) AS count
       FROM commitments
       WHERE responsible_user_id = ?
         AND status = 'active'`,
      [staffUserId]
    );

    const [[extensionsRow]] = await connectionOrPool.query(
      `SELECT COUNT(*) AS count
       FROM deadline_extensions
       WHERE requested_by = ?
         AND approval_status = 'pending'`,
      [staffUserId]
    );

    const [[resolutionsRow]] = await connectionOrPool.query(
      `SELECT COUNT(*) AS count
       FROM resolutions r
       JOIN complaints c ON r.complaint_id = c.id
       WHERE r.submitted_by = ?
         AND r.status = 'submitted'
         AND c.status = 'awaiting_verification'`,
      [staffUserId]
    );

    return {
      active_assignments: Number(assignmentsRow.count || 0),
      pending_commitments: Number(commitmentsRow.count || 0),
      pending_extensions: Number(extensionsRow.count || 0),
      awaiting_verification_resolutions: Number(resolutionsRow.count || 0)
    };
  }

  static async getUserById(userId, dbPool = pool) {
    const [rows] = await dbPool.query(
      `SELECT
        u.id,
        u.full_name,
        u.email,
        r.role_name AS role,
        u.department_id,
        d.department_name,
        u.student_identifier,
        u.phone,
        u.is_active,
        u.approval_status,
        u.approved_at,
        u.approval_remarks,
        u.email_verified_at,
        u.created_at,
        u.updated_at
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.id = ?
       LIMIT 1`,
      [userId]
    );

    if (rows.length === 0) {
      throw ApiError.notFound('User not found.');
    }

    const formatted = this._formatUser(rows[0]);
    if (formatted.role === 'Staff') {
      formatted.active_responsibilities = await this._getStaffActiveResponsibilities(dbPool, userId);
    }

    return formatted;
  }

  static async updateUserStatus(userId, isActive, actor, ipAddress = null, dbPool = pool) {
    if (Number(userId) === Number(actor.id) && !isActive) {
      throw ApiError.badRequest('Administrators cannot deactivate their own active account.');
    }

    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT u.id, u.is_active, r.role_name AS role
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.id = ?
         FOR UPDATE`,
        [userId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('User not found.');
      }

      const current = rows[0];
      const nextActiveInt = isActive ? 1 : 0;

      if (Number(current.is_active) !== nextActiveInt) {
        await connection.query(
          `UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [nextActiveInt, userId]
        );

        await AuditService.logEvent(connection, {
          actorUserId: actor.id,
          entityType: 'user',
          entityId: userId,
          action: isActive ? 'user_activated' : 'user_deactivated',
          oldValues: { is_active: Boolean(current.is_active) },
          newValues: { is_active: isActive },
          ipAddress
        });
      }

      await connection.commit();
      return await this.getUserById(userId, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async assignStaffDepartment(staffUserId, departmentId, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [userRows] = await connection.query(
        `SELECT u.id, u.full_name, u.department_id, u.is_active, r.role_name AS role
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.id = ?
         FOR UPDATE`,
        [staffUserId]
      );

      if (userRows.length === 0) {
        throw ApiError.notFound('Target user not found.');
      }

      const targetUser = userRows[0];
      if (targetUser.role !== 'Staff') {
        throw ApiError.badRequest('Department assignment via this workflow is restricted to users with the Staff role.');
      }

      if (!targetUser.is_active) {
        throw ApiError.badRequest('Cannot assign department to an inactive Staff account.');
      }

      const [deptRows] = await connection.query(
        `SELECT id, department_name, is_active FROM departments WHERE id = ? LIMIT 1`,
        [departmentId]
      );
      if (deptRows.length === 0) {
        throw ApiError.notFound('Target department not found.');
      }
      if (!deptRows[0].is_active) {
        throw ApiError.badRequest(`Target department "${deptRows[0].department_name}" is inactive.`);
      }

      if (Number(targetUser.department_id) === Number(departmentId)) {
        throw ApiError.conflict(`Staff member is already assigned to "${deptRows[0].department_name}".`);
      }

      // If changing from an existing department, verify zero active responsibilities
      if (targetUser.department_id !== null) {
        const responsibilities = await this._getStaffActiveResponsibilities(connection, staffUserId);
        const totalActive =
          responsibilities.active_assignments +
          responsibilities.pending_commitments +
          responsibilities.pending_extensions +
          responsibilities.awaiting_verification_resolutions;

        if (totalActive > 0) {
          throw ApiError.conflict(
            `Cannot transfer Staff member to another department while active responsibilities exist (${responsibilities.active_assignments} active complaint assignment(s), ${responsibilities.pending_commitments} active commitment(s), ${responsibilities.pending_extensions} pending extension(s), ${responsibilities.awaiting_verification_resolutions} awaiting-verification resolution(s)). Reassign or resolve active items before changing departments.`,
            responsibilities
          );
        }
      }

      await connection.query(
        `UPDATE users SET department_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [departmentId, staffUserId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'user',
        entityId: staffUserId,
        action: targetUser.department_id === null ? 'staff_department_assigned' : 'staff_department_changed',
        oldValues: { department_id: targetUser.department_id },
        newValues: {
          department_id: Number(departmentId),
          department_name: deptRows[0].department_name
        },
        ipAddress
      });

      await connection.commit();
      return await this.getUserById(staffUserId, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async updateUser(userId, payload, actor, ipAddress = null, dbPool = pool) {
    // If department_id is supplied for a Staff member, route through safe Staff assignment logic
    const existing = await this.getUserById(userId, dbPool);

    if (payload.department_id !== undefined && existing.role === 'Staff') {
      if (payload.department_id === null) {
        throw ApiError.badRequest('Cannot unassign a Staff member to null department; assign an active department instead.');
      }
      await this.assignStaffDepartment(userId, payload.department_id, actor, ipAddress, dbPool);
    }

    const hasProfileUpdates =
      payload.full_name !== undefined ||
      payload.phone !== undefined ||
      (payload.department_id !== undefined && existing.role !== 'Staff');

    if (!hasProfileUpdates) {
      return await this.getUserById(userId, dbPool);
    }

    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT u.id, u.full_name, u.phone, u.department_id, r.role_name AS role
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.id = ?
         FOR UPDATE`,
        [userId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('User not found.');
      }
      const current = rows[0];

      let nextDepartmentId = current.department_id;
      if (payload.department_id !== undefined && current.role !== 'Staff') {
        if (current.role === 'Administrator' && payload.department_id !== null) {
          throw ApiError.badRequest('Administrator accounts cannot be restricted to a single department.');
        }
        if (payload.department_id !== null) {
          const [deptRows] = await connection.query(
            `SELECT id, is_active FROM departments WHERE id = ? LIMIT 1`,
            [payload.department_id]
          );
          if (deptRows.length === 0) {
            throw ApiError.notFound('Target department not found.');
          }
          if (!deptRows[0].is_active) {
            throw ApiError.badRequest('Target department is inactive.');
          }
        }
        nextDepartmentId = payload.department_id;
      }

      const nextName = payload.full_name !== undefined ? payload.full_name : current.full_name;
      const nextPhone = payload.phone !== undefined ? payload.phone : current.phone;

      await connection.query(
        `UPDATE users SET full_name = ?, phone = ?, department_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [nextName, nextPhone, nextDepartmentId, userId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'user',
        entityId: userId,
        action: 'user_updated',
        oldValues: {
          full_name: current.full_name,
          phone: current.phone,
          department_id: current.department_id
        },
        newValues: {
          full_name: nextName,
          phone: nextPhone,
          department_id: nextDepartmentId
        },
        ipAddress
      });

      await connection.commit();
      return await this.getUserById(userId, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async listPendingApprovals(dbPool = pool) {
    const [rows] = await dbPool.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.department_id, d.department_name,
              r.role_name AS role, u.is_active, u.approval_status, u.created_at
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.approval_status = 'pending'
       ORDER BY u.created_at ASC`
    );
    return (rows || []).map((row) => ({
      ...this._formatUser(row),
      approval_status: row.approval_status || 'pending'
    }));
  }

  static async reviewPrivilegedAccount(userId, decision, remarks, actor, ipAddress = null, dbPool = pool) {
    if (decision !== 'approved' && decision !== 'rejected') {
      throw ApiError.badRequest("Decision must be 'approved' or 'rejected'.");
    }
    const cleanRemarks = String(remarks || '').trim();
    if (decision === 'rejected' && cleanRemarks.length < 5) {
      throw ApiError.badRequest('Rejection reason must be at least 5 characters.');
    }

    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT u.id, u.full_name, u.email, u.is_active, u.approval_status, r.role_name AS role
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.id = ? FOR UPDATE`,
        [userId]
      );
      const target = rows?.[0];
      if (!target) {
        throw ApiError.notFound('User account not found.');
      }
      if (target.approval_status !== 'pending') {
        throw ApiError.conflict(`Account is already '${target.approval_status}'.`);
      }

      const nextActive = decision === 'approved' ? 1 : 0;
      await connection.query(
        `UPDATE users
         SET approval_status = ?, is_active = ?, approved_by = ?, approved_at = CURRENT_TIMESTAMP,
             approval_remarks = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [decision, nextActive, actor.id, cleanRemarks || null, userId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'user',
        entityId: userId,
        action: decision === 'approved' ? 'privileged_account_approved' : 'privileged_account_rejected',
        oldValues: { approval_status: 'pending', is_active: false },
        newValues: { approval_status: decision, is_active: Boolean(nextActive), role: target.role },
        ipAddress
      });

      await connection.commit();
      return {
        id: target.id,
        full_name: target.full_name,
        email: target.email,
        role: target.role,
        approval_status: decision,
        is_active: Boolean(nextActive)
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }
}
