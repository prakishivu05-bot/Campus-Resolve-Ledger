import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { isHodRole, isSystemAdminRole, isFacultyRole } from '../utils/roles.js';

export class StaffService {
  /**
   * Retrieves active staff members following strict authorization rules.
   *
   * @param {object} query - Validated query parameters.
   * @param {object} user - Authenticated actor { id, role, department_id }.
   * @param {object} [dbPool] - Database connection pool.
   */
  static async getStaffDirectory(query, user, dbPool = pool) {
    if (user.role === 'Student' || isFacultyRole(user.role)) {
      throw ApiError.forbidden('Access denied. Staff directory is restricted to Administrators and Department Heads.');
    }

    let targetDepartmentId = null;

    if (isHodRole(user.role)) {
      if (!user.department_id) {
        throw ApiError.badRequest('Department Head account has no assigned department.');
      }

      // Prohibit HOD from requesting another department or unassigned staff
      if (query.department_id && Number(query.department_id) !== Number(user.department_id)) {
        throw ApiError.forbidden('Access denied. Department Heads can only access staff in their own department.');
      }
      if (query.assignment_status === 'unassigned') {
        throw ApiError.forbidden('Access denied. Department Heads can only view staff assigned to their own department.');
      }

      targetDepartmentId = user.department_id;
    } else if (isSystemAdminRole(user.role)) {
      targetDepartmentId = query.department_id || null;
    } else {
      throw ApiError.forbidden('Access denied.');
    }

    const params = [];
    let sql = `
      SELECT 
        u.id,
        u.full_name,
        u.email,
        u.phone,
        u.department_id,
        d.department_name,
        r.role_name AS designation,
        u.is_active,
        (SELECT COUNT(*)
         FROM complaint_assignments ca
         JOIN complaints c ON ca.complaint_id = c.id
         WHERE ca.assigned_to = u.id
           AND ca.unassigned_at IS NULL
           AND c.status NOT IN ('resolved', 'closed', 'rejected')) AS active_assignments_count,
        (SELECT COUNT(*)
         FROM complaint_assignments ca
         JOIN complaints c ON ca.complaint_id = c.id
         WHERE ca.assigned_to = u.id
           AND ca.unassigned_at IS NULL
           AND c.status IN ('assigned', 'reopened')) AS pending_workload_count
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE r.role_name IN ('Staff', 'Faculty')
        AND u.is_active = 1
    `;

    if (targetDepartmentId) {
      if (isHodRole(user.role)) {
        sql += ' AND (u.department_id = ? OR u.department_id IS NULL)';
      } else {
        sql += ' AND u.department_id = ?';
      }
      params.push(targetDepartmentId);
    } else if (isSystemAdminRole(user.role) && query.assignment_status === 'unassigned') {
      sql += ' AND u.department_id IS NULL';
    } else if (isSystemAdminRole(user.role) && query.assignment_status === 'assigned') {
      sql += ' AND u.department_id IS NOT NULL';
    }

    if (query.search && String(query.search).trim() !== '') {
      const pattern = `%${String(query.search).trim()}%`;
      sql += ' AND (u.full_name LIKE ? OR u.email LIKE ? OR COALESCE(u.phone, \'\') LIKE ?)';
      params.push(pattern, pattern, pattern);
    }

    sql += ' ORDER BY u.full_name ASC';

    const [rows] = await dbPool.query(sql, params);

    return rows.map((staff) => ({
      id: staff.id,
      full_name: staff.full_name,
      email: staff.email,
      phone: staff.phone,
      department_id: staff.department_id,
      department_name: staff.department_name || 'Unassigned Department',
      designation: staff.designation || 'Faculty',
      active_assignments_count: Number(staff.active_assignments_count || 0),
      pending_workload_count: Number(staff.pending_workload_count || 0),
      is_assigned: Boolean(staff.department_id),
      is_active: Boolean(staff.is_active)
    }));
  }
}
