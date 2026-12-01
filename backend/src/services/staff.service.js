import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';

export class StaffService {
  /**
   * Retrieves active staff members following strict authorization rules.
   *
   * @param {object} query - Validated query parameters.
   * @param {object} user - Authenticated actor { id, role, department_id }.
   * @param {object} [dbPool] - Database connection pool.
   */
  static async getStaffDirectory(query, user, dbPool = pool) {
    if (user.role === 'Student' || user.role === 'Staff') {
      throw ApiError.forbidden('Access denied. Staff directory is restricted to Administrators and Department Heads.');
    }

    let targetDepartmentId = null;

    if (user.role === 'Department Head') {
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
    } else if (user.role === 'Administrator') {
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
        u.is_active
      FROM users u
      JOIN roles r ON u.role_id = r.id
      LEFT JOIN departments d ON u.department_id = d.id
      WHERE r.role_name = 'Staff'
        AND u.is_active = 1
    `;

    if (targetDepartmentId) {
      sql += ' AND u.department_id = ?';
      params.push(targetDepartmentId);
    } else if (user.role === 'Administrator' && query.assignment_status === 'unassigned') {
      sql += ' AND u.department_id IS NULL';
    } else if (user.role === 'Administrator' && query.assignment_status === 'assigned') {
      sql += ' AND u.department_id IS NOT NULL';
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
      is_assigned: Boolean(staff.department_id),
      is_active: Boolean(staff.is_active)
    }));
  }
}
