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

    if (!entityType || !entityId || !action) {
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
}
