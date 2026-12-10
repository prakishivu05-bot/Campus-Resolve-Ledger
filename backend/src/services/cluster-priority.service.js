import pool from '../config/database.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { extractKeywords } from './duplicate-detection.service.js';
import {
  CANONICAL_ROLES,
  normalizeCanonicalRole
} from '../utils/roles.js';

const PRIORITY_RANK = { low: 1, medium: 2, high: 3, urgent: 4 };
const PRIORITY_SCORE_MAP = {
  low: { severity: 'low', score: 25.0 },
  medium: { severity: 'medium', score: 50.0 },
  high: { severity: 'high', score: 75.0 },
  urgent: { severity: 'critical', score: 95.0 }
};

export function extractLocationHints(location = '', title = '', description = '') {
  const text = `${location} ${title} ${description}`;
  const roomMatch = text.match(/\b(?:room|rm|lab|hall|classroom)\s*(?:no\.?|number|#)?\s*([a-z0-9-]{1,12})\b/i);
  const bldgMatch = text.match(/\b(?:block|building|wing|hostel|floor)\s*([a-z0-9-]{1,12})\b/i);
  return {
    roomHint: roomMatch ? roomMatch[1].toUpperCase() : null,
    buildingHint: bldgMatch ? bldgMatch[1].toUpperCase() : null
  };
}

export function buildClusterKey({ category_id, department_id, location, title, description }) {
  const { roomHint, buildingHint } = extractLocationHints(location, title, description);
  const locTokens = extractKeywords(location).slice(0, 3).sort().join('-');
  const issueTokens = extractKeywords(`${title} ${description}`).slice(0, 4).sort().join('-');
  const locPart = [buildingHint, roomHint, locTokens].filter(Boolean).join('_') || 'general';
  return `cat${category_id || 0}_dept${department_id || 0}_${locPart}_${issueTokens || 'issue'}`.slice(0, 180);
}

export function calculateDynamicPriority(uniqueReporterCount, currentPriority = 'medium') {
  const current = String(currentPriority || 'medium').toLowerCase();
  let target = current;
  if (uniqueReporterCount >= 5) target = 'urgent';
  else if (uniqueReporterCount >= 3) target = 'high';
  else if (uniqueReporterCount >= 2 && current === 'low') target = 'medium';

  return (PRIORITY_RANK[target] || 2) > (PRIORITY_RANK[current] || 2) ? target : current;
}

export class ClusterPriorityService {
  /**
   * Groups a newly submitted complaint with related reports (deterministic matching)
   * and escalates priority only when distinct students/reporters independently report it.
   */
  static async evaluateComplaintCluster(complaint, dbPool = pool) {
    if (!complaint?.id) return null;
    const reporterId = Number(complaint.reporter_user_id || complaint.student_id);
    const { roomHint, buildingHint } = extractLocationHints(
      complaint.location,
      complaint.title,
      complaint.description
    );
    const clusterKey = buildClusterKey(complaint);

    const conn = await dbPool.getConnection();
    let clusterInfo = null;
    try {
      await conn.beginTransaction();

      const [existingGroups] = await conn.query(
        'SELECT * FROM complaint_cluster_groups WHERE cluster_key = ? LIMIT 1 FOR UPDATE',
        [clusterKey]
      );

      let clusterId;
      let previousPriority = String(complaint.priority_level || 'medium').toLowerCase();
      if (existingGroups && existingGroups.length > 0) {
        clusterId = existingGroups[0].id;
        previousPriority = existingGroups[0].current_priority;
      } else {
        const [ins] = await conn.query(
          `INSERT INTO complaint_cluster_groups
            (cluster_key, category_id, department_id, common_location, building_hint, room_hint, report_count, unique_reporter_count, current_priority)
           VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?)`,
          [
            clusterKey,
            complaint.category_id || null,
            complaint.department_id || null,
            complaint.location || null,
            buildingHint,
            roomHint,
            previousPriority
          ]
        );
        clusterId = ins.insertId;
      }

      await conn.query(
        `INSERT IGNORE INTO complaint_cluster_members (cluster_id, complaint_id, reporter_id)
         VALUES (?, ?, ?)`,
        [clusterId, complaint.id, reporterId]
      );

      const [[counts]] = await conn.query(
        `SELECT COUNT(*) AS report_count, COUNT(DISTINCT reporter_id) AS unique_reporter_count
         FROM complaint_cluster_members
         WHERE cluster_id = ?`,
        [clusterId]
      );

      const reportCount = Number(counts?.report_count || 1);
      const uniqueReporters = Number(counts?.unique_reporter_count || 1);
      const nextPriority = calculateDynamicPriority(uniqueReporters, previousPriority);
      const priorityIncreased = (PRIORITY_RANK[nextPriority] || 2) > (PRIORITY_RANK[previousPriority] || 2);

      await conn.query(
        `UPDATE complaint_cluster_groups
         SET report_count = ?,
             unique_reporter_count = ?,
             current_priority = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [reportCount, uniqueReporters, nextPriority, clusterId]
      );

      let shouldNotify = false;
      if (priorityIncreased) {
        const scoreCfg = PRIORITY_SCORE_MAP[nextPriority] || PRIORITY_SCORE_MAP.medium;
        const [memberRows] = await conn.query(
          'SELECT complaint_id FROM complaint_cluster_members WHERE cluster_id = ?',
          [clusterId]
        );
        const memberIds = (memberRows || []).map((m) => m.complaint_id);
        if (memberIds.length > 0) {
          await conn.query(
            `UPDATE complaints
             SET priority_level = ?, priority_score = ?, severity = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id IN (?) AND status NOT IN ('resolved', 'closed', 'rejected')`,
            [nextPriority, scoreCfg.score, scoreCfg.severity, memberIds]
          );
          for (const cid of memberIds) {
            await conn.query(
              `INSERT INTO complaint_priority_history
                (complaint_id, cluster_id, previous_priority, new_priority, reason)
               VALUES (?, ?, ?, ?, ?)`,
              [
                cid,
                clusterId,
                previousPriority,
                nextPriority,
                `Auto-escalated from ${previousPriority} to ${nextPriority} after ${uniqueReporters} independent reporters reported a related issue at ${complaint.location || 'shared location'}.`
              ]
            );
          }
        }
        await conn.query(
          'UPDATE complaint_cluster_groups SET last_notified_at = CURRENT_TIMESTAMP WHERE id = ?',
          [clusterId]
        );
        shouldNotify = true;

        await AuditService.logEvent(conn, {
          actorUserId: null,
          entityType: 'complaint_cluster',
          entityId: clusterId,
          action: 'dynamic_priority_escalated',
          oldValues: { priority: previousPriority },
          newValues: { priority: nextPriority, unique_reporters: uniqueReporters, report_count: reportCount }
        });
      }

      await conn.commit();
      clusterInfo = {
        clusterId,
        clusterKey,
        reportCount,
        uniqueReporters,
        previousPriority,
        currentPriority: nextPriority,
        priorityIncreased,
        shouldNotify
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146) {
        return null;
      }
      throw err;
    } finally {
      conn.release();
    }

    if (clusterInfo?.shouldNotify) {
      const alertMsg = `Multiple students have reported a similar issue in ${complaint.location || 'the same area'}. The issue has received increased priority (${clusterInfo.currentPriority.toUpperCase()}). Please review it promptly.`;
      const [targets] = await dbPool.query(
        `SELECT DISTINCT u.id
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE u.is_active = 1
           AND (r.role_name = 'Faculty Admin'
                OR (r.role_name IN ('HOD', 'Department Head') AND u.department_id = ?))`,
        [complaint.department_id || 0]
      ).catch(() => [[]]);

      for (const row of targets || []) {
        await NotificationService.createNotification({
          recipient_user_id: row.id,
          complaint_id: complaint.id,
          notification_type: 'repeated_issue_priority_escalated',
          title: 'Repeated Issue Priority Increased',
          message: alertMsg
        }, null, dbPool).catch(() => {});
      }
    }

    return clusterInfo;
  }

  static async listClusters(user, dbPool = pool) {
    const role = normalizeCanonicalRole(user?.role);
    if (
      role !== CANONICAL_ROLES.HOD &&
      role !== CANONICAL_ROLES.FACULTY_ADMIN &&
      role !== CANONICAL_ROLES.MANAGEMENT &&
      role !== CANONICAL_ROLES.SYSTEM_ADMIN
    ) {
      return [];
    }

    try {
      const params = [];
      let where = '';
      if (role === CANONICAL_ROLES.HOD && user.department_id) {
        where = 'WHERE cg.department_id = ?';
        params.push(user.department_id);
      }

      const [rows] = await dbPool.query(
        `SELECT cg.*, cat.category_name, d.department_name
         FROM complaint_cluster_groups cg
         LEFT JOIN categories cat ON cg.category_id = cat.id
         LEFT JOIN departments d ON cg.department_id = d.id
         ${where}
         ORDER BY cg.unique_reporter_count DESC, cg.updated_at DESC
         LIMIT 50`,
        params
      );
      return rows || [];
    } catch {
      return [];
    }
  }
}
