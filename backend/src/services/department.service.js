import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';

export class DepartmentService {
  static async listDepartments(query = {}, user = null, dbPool = pool) {
    const includeInactive =
      query.include_inactive === 'true' && user?.role === 'Administrator';

    const params = [];
    let where = [];
    if (!includeInactive) {
      where.push('d.is_active = 1');
    }
    if (query.search) {
      where.push('(d.department_name LIKE ? OR d.description LIKE ?)');
      const term = `%${query.search}%`;
      params.push(term, term);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

    const [rows] = await dbPool.query(
      `SELECT
        d.id,
        d.department_name,
        d.description,
        d.department_head_id,
        d.is_active,
        d.created_at,
        d.updated_at,
        h.full_name AS department_head_name,
        h.email AS department_head_email,
        h.phone AS department_head_phone,
        (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.department_id = d.id AND r.role_name = 'Student' AND u.is_active = 1) AS student_count,
        (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.department_id = d.id AND r.role_name = 'Staff' AND u.is_active = 1) AS staff_count,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id) AS total_complaints,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id AND c.status NOT IN ('resolved', 'closed')) AS pending_complaints,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id AND c.status IN ('resolved', 'closed')) AS resolved_complaints
      FROM departments d
      LEFT JOIN users h ON d.department_head_id = h.id
      ${whereClause}
      ORDER BY d.department_name ASC`,
      params
    );

    return rows.map((d) => ({
      id: d.id,
      department_name: d.department_name,
      description: d.description,
      department_head_id: d.department_head_id,
      department_head_name: d.department_head_name || null,
      department_head_email: d.department_head_email || null,
      department_head_phone: d.department_head_phone || null,
      is_active: Boolean(d.is_active),
      student_count: Number(d.student_count || 0),
      staff_count: Number(d.staff_count || 0),
      total_complaints: Number(d.total_complaints || 0),
      pending_complaints: Number(d.pending_complaints || 0),
      resolved_complaints: Number(d.resolved_complaints || 0),
      created_at: d.created_at,
      updated_at: d.updated_at
    }));
  }

  static async getDepartmentById(departmentId, user, dbPool = pool) {
    if (user.role === 'Department Head' && Number(user.department_id) !== Number(departmentId)) {
      throw ApiError.forbidden('Access denied. Department Heads can only view their own department.');
    }

    const [rows] = await dbPool.query(
      `SELECT
        d.id,
        d.department_name,
        d.description,
        d.department_head_id,
        d.is_active,
        d.created_at,
        d.updated_at,
        h.full_name AS department_head_name,
        h.email AS department_head_email,
        h.phone AS department_head_phone,
        (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.department_id = d.id AND r.role_name = 'Student' AND u.is_active = 1) AS student_count,
        (SELECT COUNT(*) FROM users u JOIN roles r ON u.role_id = r.id WHERE u.department_id = d.id AND r.role_name = 'Staff' AND u.is_active = 1) AS staff_count,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id) AS total_complaints,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id AND c.status NOT IN ('resolved', 'closed')) AS pending_complaints,
        (SELECT COUNT(*) FROM complaints c WHERE c.department_id = d.id AND c.status IN ('resolved', 'closed')) AS resolved_complaints
      FROM departments d
      LEFT JOIN users h ON d.department_head_id = h.id
      WHERE d.id = ?
      LIMIT 1`,
      [departmentId]
    );

    if (rows.length === 0) {
      throw ApiError.notFound('Department not found.');
    }

    const d = rows[0];
    return {
      id: d.id,
      department_name: d.department_name,
      description: d.description,
      department_head_id: d.department_head_id,
      department_head_name: d.department_head_name || null,
      department_head_email: d.department_head_email || null,
      department_head_phone: d.department_head_phone || null,
      is_active: Boolean(d.is_active),
      student_count: Number(d.student_count || 0),
      staff_count: Number(d.staff_count || 0),
      total_complaints: Number(d.total_complaints || 0),
      pending_complaints: Number(d.pending_complaints || 0),
      resolved_complaints: Number(d.resolved_complaints || 0),
      created_at: d.created_at,
      updated_at: d.updated_at
    };
  }

  static async _validateDepartmentHead(connection, headUserId) {
    if (headUserId === null || headUserId === undefined) return null;
    const [rows] = await connection.query(
      `SELECT u.id, u.is_active, r.role_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.id = ? LIMIT 1`,
      [headUserId]
    );
    if (rows.length === 0) {
      throw ApiError.badRequest('Specified department_head_id user does not exist.');
    }
    if (!rows[0].is_active) {
      throw ApiError.badRequest('Specified department head account is inactive.');
    }
    if (rows[0].role_name !== 'Department Head') {
      throw ApiError.badRequest('department_head_id must reference a user with the Department Head role.');
    }
    return rows[0].id;
  }

  static async createDepartment(payload, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [existing] = await connection.query(
        `SELECT id FROM departments WHERE LOWER(department_name) = LOWER(?) LIMIT 1`,
        [payload.department_name]
      );
      if (existing.length > 0) {
        throw ApiError.conflict(`Department "${payload.department_name}" already exists.`);
      }

      if (payload.department_head_id) {
        await this._validateDepartmentHead(connection, payload.department_head_id);
      }

      const [result] = await connection.query(
        `INSERT INTO departments (department_name, description, department_head_id, is_active)
         VALUES (?, ?, ?, 1)`,
        [payload.department_name, payload.description || null, payload.department_head_id || null]
      );

      const departmentId = result.insertId;

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'department',
        entityId: departmentId,
        action: 'department_created',
        oldValues: null,
        newValues: {
          id: departmentId,
          department_name: payload.department_name,
          description: payload.description || null,
          department_head_id: payload.department_head_id || null,
          is_active: true
        },
        ipAddress
      });

      await connection.commit();
      return await this.getDepartmentById(departmentId, actor, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async updateDepartment(departmentId, payload, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, department_name, description, department_head_id, is_active
         FROM departments WHERE id = ? FOR UPDATE`,
        [departmentId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('Department not found.');
      }
      const current = rows[0];

      if (payload.department_name !== undefined) {
        const [dup] = await connection.query(
          `SELECT id FROM departments WHERE LOWER(department_name) = LOWER(?) AND id != ? LIMIT 1`,
          [payload.department_name, departmentId]
        );
        if (dup.length > 0) {
          throw ApiError.conflict(`Department "${payload.department_name}" already exists.`);
        }
      }

      if (payload.department_head_id !== undefined && payload.department_head_id !== null) {
        await this._validateDepartmentHead(connection, payload.department_head_id);
      }

      const nextName =
        payload.department_name !== undefined ? payload.department_name : current.department_name;
      const nextDesc =
        payload.description !== undefined ? payload.description : current.description;
      const nextHeadId =
        payload.department_head_id !== undefined
          ? payload.department_head_id
          : current.department_head_id;

      await connection.query(
        `UPDATE departments SET department_name = ?, description = ?, department_head_id = ? WHERE id = ?`,
        [nextName, nextDesc, nextHeadId, departmentId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'department',
        entityId: departmentId,
        action: 'department_updated',
        oldValues: {
          department_name: current.department_name,
          description: current.description,
          department_head_id: current.department_head_id
        },
        newValues: {
          department_name: nextName,
          description: nextDesc,
          department_head_id: nextHeadId
        },
        ipAddress
      });

      await connection.commit();
      return await this.getDepartmentById(departmentId, actor, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async updateDepartmentStatus(departmentId, isActive, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, department_name, is_active FROM departments WHERE id = ? FOR UPDATE`,
        [departmentId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('Department not found.');
      }
      const current = rows[0];

      // Dependency check before deactivation
      if (!isActive) {
        const [[userDeps]] = await connection.query(
          `SELECT COUNT(*) AS active_users FROM users WHERE department_id = ? AND is_active = 1`,
          [departmentId]
        );
        const [[complaintDeps]] = await connection.query(
          `SELECT COUNT(*) AS open_complaints FROM complaints WHERE department_id = ? AND status NOT IN ('resolved', 'closed')`,
          [departmentId]
        );

        const activeUsers = Number(userDeps.active_users || 0);
        const openComplaints = Number(complaintDeps.open_complaints || 0);

        if (activeUsers > 0 || openComplaints > 0) {
          throw ApiError.conflict(
            `Cannot deactivate department "${current.department_name}" while it has ${activeUsers} active user(s) and ${openComplaints} open complaint(s). Reassign or resolve dependent records first.`
          );
        }
      }

      const nextActiveInt = isActive ? 1 : 0;
      if (Number(current.is_active) !== nextActiveInt) {
        await connection.query(`UPDATE departments SET is_active = ? WHERE id = ?`, [
          nextActiveInt,
          departmentId
        ]);

        await AuditService.logEvent(connection, {
          actorUserId: actor.id,
          entityType: 'department',
          entityId: departmentId,
          action: isActive ? 'department_activated' : 'department_deactivated',
          oldValues: { is_active: Boolean(current.is_active) },
          newValues: { is_active: isActive },
          ipAddress
        });
      }

      await connection.commit();
      return await this.getDepartmentById(departmentId, actor, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }
}
