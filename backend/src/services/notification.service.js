import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import {
  internalNotificationSchema,
  listNotificationQuerySchema
} from '../utils/notification-validation.js';

export class NotificationService {
  /**
   * Internal method to create an in-app notification.
   * Supports execution inside an existing caller-provided transaction or on its own connection.
   * If a connection is passed in, caller preserves transaction ownership (service will NOT commit, rollback, or release).
   *
   * @param {object} notificationData - { recipient_user_id, complaint_id?, commitment_id?, notification_type, title, message }
   * @param {object|null} [connection] - Caller transaction connection.
   * @param {object} [dbPool] - Database pool if connection not provided.
   * @param {object} [options] - Additional options (e.g. validateEntities).
   */
  static async createNotification(
    notificationData,
    connection = null,
    dbPool = pool,
    options = {}
  ) {
    const validated = internalNotificationSchema.parse(notificationData);
    const {
      recipient_user_id,
      complaint_id = null,
      commitment_id = null,
      notification_type,
      title,
      message
    } = validated;

    const isExternalTx = Boolean(connection);
    const conn = isExternalTx ? connection : await dbPool.getConnection();

    try {
      if (!isExternalTx) {
        await conn.beginTransaction();
      }

      // If caller explicitly requests skipping entity existence checks, or if running inside
      // an external transaction from an internal service where foreign entities are pre-validated,
      // skip redundant SELECT checks unless explicitly requested.
      const shouldValidateEntities = options.validateEntities ?? !isExternalTx;

      if (shouldValidateEntities) {
        // 1. Verify recipient user exists
        const [users] = await conn.query(
          'SELECT id, is_active FROM users WHERE id = ? LIMIT 1',
          [recipient_user_id]
        );
        if (!users || users.length === 0) {
          throw ApiError.badRequest('Recipient user does not exist.');
        }

        // 2. If complaint_id is provided, verify complaint exists
        if (complaint_id) {
          const [complaints] = await conn.query(
            'SELECT id FROM complaints WHERE id = ? LIMIT 1',
            [complaint_id]
          );
          if (!complaints || complaints.length === 0) {
            throw ApiError.badRequest('Referenced complaint does not exist.');
          }
        }

        // 3. If commitment_id is provided, verify commitment exists
        if (commitment_id) {
          const [commitments] = await conn.query(
            'SELECT id FROM commitments WHERE id = ? LIMIT 1',
            [commitment_id]
          );
          if (!commitments || commitments.length === 0) {
            throw ApiError.badRequest('Referenced commitment does not exist.');
          }
        }
      }

      // 4. Insert notification record
      const [result] = await conn.query(
        `INSERT INTO notifications (
          recipient_user_id,
          complaint_id,
          commitment_id,
          notification_type,
          title,
          message,
          is_read,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, FALSE, CURRENT_TIMESTAMP)`,
        [
          recipient_user_id,
          complaint_id,
          commitment_id,
          notification_type.trim(),
          title.trim(),
          message.trim()
        ]
      );

      if (!isExternalTx) {
        await conn.commit();
      }

      return {
        id: result?.insertId,
        recipient_user_id,
        complaint_id,
        commitment_id,
        notification_type: notification_type.trim(),
        title: title.trim(),
        message: message.trim(),
        is_read: false,
        created_at: new Date().toISOString()
      };
    } catch (err) {
      if (!isExternalTx) {
        await conn.rollback();
      }
      throw err;
    } finally {
      if (!isExternalTx) {
        conn.release();
      }
    }
  }

  /**
   * Retrieves paginated notifications for the authenticated user only.
   * Stable ordering by created_at DESC, id DESC.
   *
   * @param {number} userId - Authenticated user ID.
   * @param {object} queryParams - { page, limit, unread_only }
   * @param {object} [dbPool] - Database pool.
   */
  static async getUserNotifications(userId, queryParams = {}, dbPool = pool) {
    const validated = listNotificationQuerySchema.parse(queryParams);
    const { page, limit, unread_only } = validated;
    const offset = (page - 1) * limit;

    const whereClauses = ['n.recipient_user_id = ?'];
    const params = [userId];

    if (unread_only) {
      whereClauses.push('n.is_read = FALSE');
    }

    const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

    // 1. Count total matching notifications
    const countSql = `SELECT COUNT(*) AS total FROM notifications n ${whereSql}`;
    const [countRows] = await dbPool.query(countSql, params);
    const total = Number(countRows[0]?.total || 0);

    // 2. Fetch page records
    const selectSql = `
      SELECT 
        n.id,
        n.recipient_user_id,
        n.complaint_id,
        c.complaint_code,
        n.commitment_id,
        n.notification_type,
        n.title,
        n.message,
        n.is_read = 1 AS is_read,
        n.created_at,
        n.read_at
      FROM notifications n
      LEFT JOIN complaints c ON n.complaint_id = c.id
      ${whereSql}
      ORDER BY n.created_at DESC, n.id DESC
      LIMIT ? OFFSET ?
    `;

    const [rows] = await dbPool.query(selectSql, [...params, limit, offset]);

    const totalPages = Math.ceil(total / limit) || 1;

    return {
      notifications: rows.map((r) => ({
        id: r.id,
        recipient_user_id: r.recipient_user_id,
        complaint_id: r.complaint_id,
        complaint_code: r.complaint_code || null,
        commitment_id: r.commitment_id,
        notification_type: r.notification_type,
        title: r.title,
        message: r.message,
        is_read: Boolean(r.is_read),
        created_at: r.created_at,
        read_at: r.read_at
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

  /**
   * Retrieves unread notification count for authenticated user using indexed query.
   *
   * @param {number} userId - Authenticated user ID.
   * @param {object} [dbPool] - Database pool.
   */
  static async getUnreadCount(userId, dbPool = pool) {
    const [rows] = await dbPool.query(
      'SELECT COUNT(*) AS unread_count FROM notifications WHERE recipient_user_id = ? AND is_read = FALSE',
      [userId]
    );

    return {
      unread_count: Number(rows[0]?.unread_count || 0)
    };
  }

  /**
   * Marks a single notification as read.
   * Verifies that the notification belongs to the authenticated user.
   * Safe and idempotent.
   *
   * @param {number} notificationId - Notification ID.
   * @param {number} userId - Authenticated user ID.
   * @param {object} [dbPool] - Database pool.
   */
  static async markAsRead(notificationId, userId, dbPool = pool) {
    const numId = Number(notificationId);
    if (!Number.isInteger(numId) || numId <= 0) {
      throw ApiError.badRequest('Invalid notification ID.');
    }

    const [rows] = await dbPool.query(
      'SELECT id, recipient_user_id, is_read, read_at FROM notifications WHERE id = ?',
      [numId]
    );

    if (!rows || rows.length === 0 || rows[0].recipient_user_id !== userId) {
      // 404 prevents enumeration of other users' notification IDs
      throw ApiError.notFound('Notification not found.');
    }

    const existing = rows[0];

    // Idempotency: if already read, return existing state
    if (existing.is_read) {
      return {
        id: existing.id,
        is_read: true,
        read_at: existing.read_at
      };
    }

    await dbPool.query(
      'UPDATE notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP WHERE id = ? AND recipient_user_id = ?',
      [numId, userId]
    );

    const [updatedRows] = await dbPool.query(
      'SELECT id, is_read, read_at FROM notifications WHERE id = ?',
      [numId]
    );

    return {
      id: updatedRows[0].id,
      is_read: true,
      read_at: updatedRows[0].read_at
    };
  }

  /**
   * Marks all unread notifications for the authenticated user as read.
   *
   * @param {number} userId - Authenticated user ID.
   * @param {object} [dbPool] - Database pool.
   */
  static async markAllAsRead(userId, dbPool = pool) {
    const [result] = await dbPool.query(
      'UPDATE notifications SET is_read = TRUE, read_at = CURRENT_TIMESTAMP WHERE recipient_user_id = ? AND is_read = FALSE',
      [userId]
    );

    return {
      updated_count: Number(result.affectedRows || 0)
    };
  }
}
