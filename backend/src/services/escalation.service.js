import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';

export class EscalationService {
  static _assertEscalationViewer(user) {
    if (!user || !['Administrator', 'Department Head'].includes(user.role)) {
      throw ApiError.forbidden('Access denied. Only Administrators and Department Heads can access escalations.');
    }
    if (user.role === 'Department Head' && !user.department_id) {
      throw ApiError.forbidden('Department Head account has no associated department.');
    }
  }

  static _formatRow(row) {
    return {
      id: row.id,
      commitment_id: row.commitment_id,
      complaint_id: row.complaint_id,
      complaint_code: row.complaint_code || null,
      complaint_title: row.complaint_title || null,
      department_id: row.current_department_id || null,
      department_name: row.department_name || null,
      escalated_to: row.escalated_to,
      escalated_to_name: row.escalated_to_name || null,
      escalated_by: row.escalated_by,
      escalation_level: Number(row.escalation_level),
      reason: row.reason,
      status: row.status,
      acknowledged_by: row.acknowledged_by || null,
      acknowledged_by_name: row.acknowledged_by_name || null,
      acknowledged_at: row.acknowledged_at || null,
      resolved_by: row.resolved_by || null,
      resolved_by_name: row.resolved_by_name || null,
      resolved_at: row.resolved_at || null,
      resolution_remarks: row.resolution_remarks || null,
      commitment_status: row.commitment_status || null,
      current_deadline: row.current_deadline || null,
      created_at: row.created_at,
      updated_at: row.updated_at || null
    };
  }

  static async listEscalations(query = {}, user, dbPool = pool) {
    this._assertEscalationViewer(user);

    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const offset = (page - 1) * limit;

    if (
      user.role === 'Department Head' &&
      query.department_id !== undefined &&
      Number(query.department_id) !== Number(user.department_id)
    ) {
      throw ApiError.forbidden('Access denied. Department Heads can only view escalations for their own department.');
    }

    const conditions = [];
    const params = [];

    if (user.role === 'Department Head') {
      conditions.push('COALESCE(c.department_id, cm.responsible_department_id) = ?');
      params.push(Number(user.department_id));
    } else if (query.department_id !== undefined) {
      conditions.push('COALESCE(c.department_id, cm.responsible_department_id) = ?');
      params.push(Number(query.department_id));
    }

    if (query.status) {
      conditions.push('e.status = ?');
      params.push(query.status);
    }

    if (query.escalation_level !== undefined) {
      conditions.push('e.escalation_level = ?');
      params.push(Number(query.escalation_level));
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [[countRow]] = await dbPool.query(
      `SELECT COUNT(*) AS total
       FROM escalations e
       JOIN commitments cm ON e.commitment_id = cm.id
       JOIN complaints c ON e.complaint_id = c.id
       ${whereClause}`,
      params
    );

    const total = Number(countRow?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await dbPool.query(
      `SELECT
         e.*,
         c.complaint_code,
         c.title AS complaint_title,
         COALESCE(c.department_id, cm.responsible_department_id) AS current_department_id,
         d.department_name,
         cm.status AS commitment_status,
         cm.current_deadline,
         u_to.full_name AS escalated_to_name,
         u_ack.full_name AS acknowledged_by_name,
         u_res.full_name AS resolved_by_name
       FROM escalations e
       JOIN commitments cm ON e.commitment_id = cm.id
       JOIN complaints c ON e.complaint_id = c.id
       LEFT JOIN departments d ON COALESCE(c.department_id, cm.responsible_department_id) = d.id
       LEFT JOIN users u_to ON e.escalated_to = u_to.id
       LEFT JOIN users u_ack ON e.acknowledged_by = u_ack.id
       LEFT JOIN users u_res ON e.resolved_by = u_res.id
       ${whereClause}
       ORDER BY e.created_at DESC, e.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return {
      escalations: rows.map((r) => this._formatRow(r)),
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

  static async getEscalationById(escalationId, user, dbPool = pool) {
    this._assertEscalationViewer(user);

    const [rows] = await dbPool.query(
      `SELECT
         e.*,
         c.complaint_code,
         c.title AS complaint_title,
         COALESCE(c.department_id, cm.responsible_department_id) AS current_department_id,
         d.department_name,
         cm.status AS commitment_status,
         cm.current_deadline,
         u_to.full_name AS escalated_to_name,
         u_ack.full_name AS acknowledged_by_name,
         u_res.full_name AS resolved_by_name
       FROM escalations e
       JOIN commitments cm ON e.commitment_id = cm.id
       JOIN complaints c ON e.complaint_id = c.id
       LEFT JOIN departments d ON COALESCE(c.department_id, cm.responsible_department_id) = d.id
       LEFT JOIN users u_to ON e.escalated_to = u_to.id
       LEFT JOIN users u_ack ON e.acknowledged_by = u_ack.id
       LEFT JOIN users u_res ON e.resolved_by = u_res.id
       WHERE e.id = ?
       LIMIT 1`,
      [escalationId]
    );

    if (!rows || rows.length === 0) {
      throw ApiError.notFound('Escalation not found.');
    }

    const row = rows[0];
    if (
      user.role === 'Department Head' &&
      Number(row.current_department_id) !== Number(user.department_id)
    ) {
      throw ApiError.forbidden('Access denied. Department Heads can only access escalations in their own department.');
    }

    return this._formatRow(row);
  }

  static async acknowledgeEscalation(escalationId, user, ipAddress = null, dbPool = pool) {
    this._assertEscalationViewer(user);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      const [rows] = await connection.query(
        `SELECT
           e.*,
           COALESCE(c.department_id, cm.responsible_department_id) AS current_department_id
         FROM escalations e
         JOIN commitments cm ON e.commitment_id = cm.id
         JOIN complaints c ON e.complaint_id = c.id
         WHERE e.id = ?
         FOR UPDATE`,
        [escalationId]
      );

      if (!rows || rows.length === 0) {
        throw ApiError.notFound('Escalation not found.');
      }

      const esc = rows[0];
      if (
        user.role === 'Department Head' &&
        Number(esc.current_department_id) !== Number(user.department_id)
      ) {
        throw ApiError.forbidden('Access denied. Department Heads can only acknowledge escalations in their own department.');
      }

      if (esc.status !== 'open') {
        throw ApiError.conflict(`Escalation cannot be acknowledged because its current status is '${esc.status}'.`);
      }

      await connection.query(
        `UPDATE escalations
         SET status = 'acknowledged',
             acknowledged_by = ?,
             acknowledged_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [user.id, escalationId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'escalation',
        entityId: escalationId,
        action: 'escalation_acknowledged',
        oldValues: { status: esc.status },
        newValues: { status: 'acknowledged', acknowledged_by: user.id },
        ipAddress
      });

      await connection.commit();
      return await this.getEscalationById(escalationId, user, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async resolveEscalation(escalationId, remarks, user, ipAddress = null, dbPool = pool) {
    this._assertEscalationViewer(user);

    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      const [rows] = await connection.query(
        `SELECT
           e.*,
           COALESCE(c.department_id, cm.responsible_department_id) AS current_department_id
         FROM escalations e
         JOIN commitments cm ON e.commitment_id = cm.id
         JOIN complaints c ON e.complaint_id = c.id
         WHERE e.id = ?
         FOR UPDATE`,
        [escalationId]
      );

      if (!rows || rows.length === 0) {
        throw ApiError.notFound('Escalation not found.');
      }

      const esc = rows[0];
      if (
        user.role === 'Department Head' &&
        Number(esc.current_department_id) !== Number(user.department_id)
      ) {
        throw ApiError.forbidden('Access denied. Department Heads can only resolve escalations in their own department.');
      }

      if (esc.status === 'resolved') {
        throw ApiError.conflict('Escalation is already resolved.');
      }

      await connection.query(
        `UPDATE escalations
         SET status = 'resolved',
             resolved_by = ?,
             resolved_at = CURRENT_TIMESTAMP,
             resolution_remarks = ?
         WHERE id = ?`,
        [user.id, remarks, escalationId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'escalation',
        entityId: escalationId,
        action: 'escalation_resolved',
        oldValues: { status: esc.status },
        newValues: { status: 'resolved', resolved_by: user.id, resolution_remarks: remarks },
        ipAddress
      });

      await connection.commit();
      return await this.getEscalationById(escalationId, user, dbPool);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Automatically resolves open/acknowledged escalations for a commitment inside
   * the caller's active transaction when the commitment is fulfilled or cancelled.
   */
  static async resolveEscalationsForCommitment(
    connection,
    commitmentId,
    actorUserId = null,
    remarks = 'Commitment resolved; escalation closed automatically.',
    ipAddress = null
  ) {
    const [openEscalations] = await connection.query(
      `SELECT id, status
       FROM escalations
       WHERE commitment_id = ?
         AND status IN ('open', 'acknowledged')
       FOR UPDATE`,
      [commitmentId]
    );

    if (!openEscalations || openEscalations.length === 0) {
      return 0;
    }

    for (const esc of openEscalations) {
      await connection.query(
        `UPDATE escalations
         SET status = 'resolved',
             resolved_by = ?,
             resolved_at = CURRENT_TIMESTAMP,
             resolution_remarks = ?
         WHERE id = ?`,
        [actorUserId, remarks, esc.id]
      );

      await AuditService.logEvent(connection, {
        actorUserId,
        entityType: 'escalation',
        entityId: esc.id,
        action: 'escalation_resolved',
        oldValues: { status: esc.status },
        newValues: {
          status: 'resolved',
          resolved_by: actorUserId,
          resolution_remarks: remarks,
          auto_resolved_by_commitment: commitmentId
        },
        ipAddress
      });
    }

    return openEscalations.length;
  }
}
