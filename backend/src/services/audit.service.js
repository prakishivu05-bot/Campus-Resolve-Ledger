import pool from '../config/database.js';

/**
 * Service for append-only audit logging across institutional operations.
 */
export class AuditService {
  /**
   * Records an audit event in audit_logs table.
   * Participates in existing transaction if an active connection is supplied.
   *
   * @param {object} connectionOrPool - Active MySQL connection or default pool.
   * @param {object} auditData
   * @param {number|null} auditData.actorUserId - User ID performing the action, or null for system.
   * @param {string} auditData.entityType - e.g. 'complaint', 'assignment', 'user'.
   * @param {number} auditData.entityId - ID of the target entity.
   * @param {string} auditData.action - e.g. 'complaint_created', 'complaint_assigned', 'status_changed'.
   * @param {object|null} [auditData.oldValues] - State before mutation (never secrets).
   * @param {object|null} [auditData.newValues] - State after mutation (never secrets).
   * @param {string|null} [auditData.ipAddress] - Request IP address.
   */
  static async logEvent(connectionOrPool, auditData) {
    const executor = connectionOrPool || pool;
    const {
      actorUserId = null,
      entityType,
      entityId,
      action,
      oldValues = null,
      newValues = null,
      ipAddress = null
    } = auditData;

    if (!entityType || entityId === null || entityId === undefined || !action) {
      throw new Error('Audit log event missing required parameters (entityType, entityId, action).');
    }

    const oldValuesJson = oldValues ? JSON.stringify(oldValues) : null;
    const newValuesJson = newValues ? JSON.stringify(newValues) : null;

    await executor.query(
      `INSERT INTO audit_logs 
        (actor_user_id, entity_type, entity_id, action, old_values, new_values, ip_address, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [actorUserId, entityType, entityId, action, oldValuesJson, newValuesJson, ipAddress]
    );
  }

  static _sanitizePayload(raw) {
    if (raw === null || raw === undefined) return null;
    let parsed = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        return null;
      }
    }
    if (typeof parsed !== 'object' || parsed === null) return null;

    const sensitiveKeys = new Set([
      'password',
      'password_hash',
      'token',
      'access_token',
      'refresh_token',
      'secret',
      'authorization'
    ]);

    const clean = (obj) => {
      if (Array.isArray(obj)) return obj.map(clean);
      if (typeof obj !== 'object' || obj === null) return obj;
      const out = {};
      for (const [k, v] of Object.entries(obj)) {
        if (sensitiveKeys.has(k.toLowerCase())) continue;
        out[k] = clean(v);
      }
      return out;
    };

    return clean(parsed);
  }

  static _deriveOutcome(action) {
    const act = String(action || '').toLowerCase();
    if (act.includes('failed') || act.includes('denied')) return 'Denied';
    if (act.includes('rejected')) return 'Rejected';
    if (act.includes('approved') || act.includes('accepted') || act.includes('success')) return 'Approved';
    return 'Recorded';
  }

  /**
   * Lists institution-wide audit logs for System Admin with filtering & pagination.
   */
  static async listAuditLogs(query = {}, dbPool = pool) {
    const page = Number(query.page || 1);
    const limit = Number(query.limit || 20);
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];

    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        '(u.full_name LIKE ? OR u.email LIKE ? OR al.action LIKE ? OR al.entity_type LIKE ? OR CAST(al.entity_id AS CHAR) LIKE ?)'
      );
      params.push(term, term, term, term, term);
    }

    if (query.action) {
      conditions.push('al.action = ?');
      params.push(query.action);
    }

    if (query.entity_type) {
      conditions.push('al.entity_type = ?');
      params.push(query.entity_type);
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

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [[countRow]] = await dbPool.query(
      `SELECT COUNT(*) AS total
       FROM audit_logs al
       LEFT JOIN users u ON al.actor_user_id = u.id
       LEFT JOIN roles r ON u.role_id = r.id
       ${whereClause}`,
      params
    );

    const total = Number(countRow?.total || 0);
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const [rows] = await dbPool.query(
      `SELECT
        al.id,
        al.actor_user_id,
        u.full_name AS actor_name,
        u.email AS actor_email,
        r.role_name AS actor_role,
        al.entity_type,
        al.entity_id,
        al.action,
        al.old_values,
        al.new_values,
        al.created_at
       FROM audit_logs al
       LEFT JOIN users u ON al.actor_user_id = u.id
       LEFT JOIN roles r ON u.role_id = r.id
       ${whereClause}
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    return {
      logs: (rows || []).map((row) => ({
        id: row.id,
        actor_user_id: row.actor_user_id,
        actor_name: row.actor_name || null,
        actor_email: row.actor_email || null,
        actor_role: row.actor_role || null,
        entity_type: row.entity_type,
        entity_id: row.entity_id,
        action: row.action,
        outcome: this._deriveOutcome(row.action),
        old_values: this._sanitizePayload(row.old_values),
        new_values: this._sanitizePayload(row.new_values),
        created_at: row.created_at
      })),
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
}
