import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';

export class CategoryService {
  static async listCategories(query = {}, user = null, dbPool = pool) {
    const includeInactive =
      query.include_inactive === 'true' && user?.role === 'Administrator';

    let sql = `
      SELECT id, category_name, description, is_active, created_at
      FROM categories
    `;
    if (!includeInactive) {
      sql += ' WHERE is_active = 1';
    }
    sql += ' ORDER BY id ASC';

    const [rows] = await dbPool.query(sql);
    return rows.map((row) => ({
      id: row.id,
      category_name: row.category_name,
      description: row.description,
      is_active: Boolean(row.is_active),
      created_at: row.created_at
    }));
  }

  static async createCategory(payload, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [existing] = await connection.query(
        `SELECT id FROM categories WHERE LOWER(category_name) = LOWER(?) LIMIT 1`,
        [payload.category_name]
      );
      if (existing.length > 0) {
        throw ApiError.conflict(`Category "${payload.category_name}" already exists.`);
      }

      const [result] = await connection.query(
        `INSERT INTO categories (category_name, description, is_active) VALUES (?, ?, 1)`,
        [payload.category_name, payload.description || null]
      );

      const categoryId = result.insertId;
      const newValues = {
        id: categoryId,
        category_name: payload.category_name,
        description: payload.description || null,
        is_active: true
      };

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'category',
        entityId: categoryId,
        action: 'category_created',
        oldValues: null,
        newValues,
        ipAddress
      });

      await connection.commit();
      return newValues;
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async updateCategory(categoryId, payload, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, category_name, description, is_active, created_at FROM categories WHERE id = ? FOR UPDATE`,
        [categoryId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('Category not found.');
      }
      const current = rows[0];

      if (payload.category_name !== undefined) {
        const [dup] = await connection.query(
          `SELECT id FROM categories WHERE LOWER(category_name) = LOWER(?) AND id != ? LIMIT 1`,
          [payload.category_name, categoryId]
        );
        if (dup.length > 0) {
          throw ApiError.conflict(`Category "${payload.category_name}" already exists.`);
        }
      }

      const nextName =
        payload.category_name !== undefined ? payload.category_name : current.category_name;
      const nextDesc =
        payload.description !== undefined ? payload.description : current.description;

      await connection.query(
        `UPDATE categories SET category_name = ?, description = ? WHERE id = ?`,
        [nextName, nextDesc, categoryId]
      );

      await AuditService.logEvent(connection, {
        actorUserId: actor.id,
        entityType: 'category',
        entityId: categoryId,
        action: 'category_updated',
        oldValues: {
          category_name: current.category_name,
          description: current.description
        },
        newValues: {
          category_name: nextName,
          description: nextDesc
        },
        ipAddress
      });

      await connection.commit();
      return {
        id: categoryId,
        category_name: nextName,
        description: nextDesc,
        is_active: Boolean(current.is_active),
        created_at: current.created_at
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  static async updateCategoryStatus(categoryId, isActive, actor, ipAddress = null, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id, category_name, description, is_active, created_at FROM categories WHERE id = ? FOR UPDATE`,
        [categoryId]
      );
      if (rows.length === 0) {
        throw ApiError.notFound('Category not found.');
      }
      const current = rows[0];
      const nextActiveInt = isActive ? 1 : 0;

      if (Number(current.is_active) !== nextActiveInt) {
        await connection.query(`UPDATE categories SET is_active = ? WHERE id = ?`, [
          nextActiveInt,
          categoryId
        ]);

        await AuditService.logEvent(connection, {
          actorUserId: actor.id,
          entityType: 'category',
          entityId: categoryId,
          action: isActive ? 'category_activated' : 'category_deactivated',
          oldValues: { is_active: Boolean(current.is_active) },
          newValues: { is_active: isActive },
          ipAddress
        });
      }

      await connection.commit();
      return {
        id: categoryId,
        category_name: current.category_name,
        description: current.description,
        is_active: isActive,
        created_at: current.created_at
      };
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }
}
