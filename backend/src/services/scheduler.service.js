import pool from '../config/database.js';
import { loadEscalationPolicy } from '../config/escalation-policy.js';
import { NotificationService } from './notification.service.js';
import { AuditService } from './audit.service.js';
import { extractDeadlineFromStatusRemarks } from './ai/ai-deadline.service.js';

const ADVISORY_LOCK_NAME = 'crl_escalation_scheduler';

function logStructured(level, event, meta = {}) {
  const payload = {
    ts: new Date().toISOString(),
    component: 'SchedulerService',
    event,
    ...meta
  };
  const line = JSON.stringify(payload);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

export class SchedulerService {
  static _intervalId = null;
  static _inFlightPromise = null;
  static _isShuttingDown = false;

  static _buildIdFilter(columnSql, ids) {
    if (ids === undefined || ids === null) return { clause: '', params: [], skip: false };
    if (!Array.isArray(ids) || ids.length === 0) return { clause: '', params: [], skip: true };
    return { clause: ` AND ${columnSql} IN (?)`, params: [ids], skip: false };
  }

  static async _getActiveUsersByRoles(connection, roleNames = []) {
    if (!Array.isArray(roleNames) || roleNames.length === 0) return [];
    try {
      const [rows] = await connection.query(
        `SELECT u.id
         FROM users u
         JOIN roles r ON u.role_id = r.id
         WHERE r.role_name IN (?) AND u.is_active = 1
         ORDER BY u.id ASC`,
        [roleNames]
      );
      return Array.isArray(rows) ? rows.map((r) => Number(r.id)).filter((id) => Number.isInteger(id) && id > 0) : [];
    } catch {
      return [];
    }
  }

  static async _getActiveAdmins(connection) {
    const [rows] = await connection.query(
      `SELECT u.id
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE r.role_name = 'Administrator' AND u.is_active = 1
       ORDER BY u.id ASC`
    );
    return rows.map((r) => r.id);
  }

  static async _resolveDepartmentRecipients(connection, departmentId) {
    if (departmentId) {
      const [deptRows] = await connection.query(
        `SELECT d.department_head_id, u.is_active AS hod_active
         FROM departments d
         LEFT JOIN users u ON d.department_head_id = u.id
         WHERE d.id = ?
         LIMIT 1`,
        [departmentId]
      );
      const headId = deptRows[0]?.department_head_id;
      const headActive = Boolean(deptRows[0]?.hod_active);
      if (headId && headActive) {
        return { recipientIds: [headId], usedFallback: false };
      }
    }
    const adminIds = await this._getActiveAdmins(connection);
    return { recipientIds: adminIds, usedFallback: true };
  }

  static async _dispatchReminderAtomic(
    connection,
    { reminderType, entityType, entityId, referenceAt, recipientUserId, complaintId = null, commitmentId = null, title, message }
  ) {
    try {
      await connection.query(
        `INSERT INTO reminder_dispatches
          (reminder_type, entity_type, entity_id, reference_at, recipient_user_id)
         VALUES (?, ?, ?, ?, ?)`,
        [reminderType, entityType, entityId, referenceAt, recipientUserId]
      );
    } catch (err) {
      if (err?.code === 'ER_DUP_ENTRY') {
        return false; // Already dispatched for this snapshot & recipient
      }
      throw err;
    }

    await NotificationService.createNotification(
      {
        recipient_user_id: recipientUserId,
        complaint_id: complaintId,
        commitment_id: commitmentId,
        notification_type: reminderType,
        title,
        message
      },
      connection
    );

    await AuditService.logEvent(connection, {
      actorUserId: null,
      entityType,
      entityId,
      action: 'reminder_dispatched',
      oldValues: null,
      newValues: {
        reminder_type: reminderType,
        recipient_user_id: recipientUserId,
        reference_at: referenceAt
      }
    });

    return true;
  }

  static async _processR1ApproachingDeadlines(dbPool, policy, summary, scope = null) {
    const idFilter = this._buildIdFilter('cm.id', scope?.commitmentIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT
         cm.id AS commitment_id,
         cm.complaint_id,
         cm.current_deadline,
         c.complaint_code,
         COALESCE(c.department_id, cm.responsible_department_id) AS department_id,
         COALESCE(
           (SELECT ca.assigned_to
            FROM complaint_assignments ca
            WHERE ca.complaint_id = cm.complaint_id AND ca.unassigned_at IS NULL
            ORDER BY ca.assigned_at DESC
            LIMIT 1),
           cm.responsible_user_id
         ) AS recipient_user_id
       FROM commitments cm
       JOIN complaints c ON cm.complaint_id = c.id
       WHERE cm.status = 'active'
         AND cm.current_deadline > NOW()
         AND cm.current_deadline <= DATE_ADD(NOW(), INTERVAL ? HOUR)${idFilter.clause}`,
      [policy.REMINDER_DEADLINE_HOURS, ...idFilter.params]
    );

    summary.eligibleReminders += candidates.length;

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT cm.id, cm.status, cm.current_deadline, cm.complaint_id, cm.responsible_user_id
           FROM commitments cm
           WHERE cm.id = ?
             AND cm.status = 'active'
             AND cm.current_deadline > NOW()
             AND cm.current_deadline <= DATE_ADD(NOW(), INTERVAL ? HOUR)
           FOR UPDATE SKIP LOCKED`,
          [row.commitment_id, policy.REMINDER_DEADLINE_HOURS]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        const recipients = new Set();
        if (row.recipient_user_id) recipients.add(Number(row.recipient_user_id));
        if (row.department_id) {
          const { recipientIds } = await this._resolveDepartmentRecipients(conn, row.department_id);
          for (const hodId of recipientIds) recipients.add(Number(hodId));
        }
        const oversightIds = await this._getActiveUsersByRoles(conn, ['Faculty Admin', 'Management']);
        for (const oversightId of oversightIds) recipients.add(Number(oversightId));

        const hoursLeft = Math.max(
          1,
          Math.ceil((new Date(locked[0].current_deadline).getTime() - Date.now()) / (60 * 60 * 1000))
        );
        const daysLabel = hoursLeft >= 24 ? `${Math.ceil(hoursLeft / 24)} day(s)` : `${hoursLeft} hour(s)`;
        let tierType = 'deadline_reminder_approaching';
        if (!Array.isArray(scope?.commitmentIds)) {
          if (hoursLeft <= 4) tierType = 'deadline_reminder_due_today';
          else if (hoursLeft <= 24) tierType = 'deadline_reminder_1d';
          else if (hoursLeft <= 48) tierType = 'deadline_reminder_2d';
        }
        const deadlineFormatted = new Date(locked[0].current_deadline).toLocaleDateString('en-GB');

        for (const recipientId of recipients) {
          const dispatched = await this._dispatchReminderAtomic(conn, {
            reminderType: tierType,
            entityType: 'commitment',
            entityId: row.commitment_id,
            referenceAt: locked[0].current_deadline,
            recipientUserId: recipientId,
            complaintId: row.complaint_id,
            commitmentId: row.commitment_id,
            title: hoursLeft <= 24 ? 'Urgent Deadline Reminder' : 'Deadline Approaching Reminder',
            message: `Complaint ${row.complaint_code || row.complaint_id} (Commitment #${row.commitment_id}) is due in ~${daysLabel} (Deadline: ${deadlineFormatted}). Next action: complete & verify resolution before deadline.`
          });
          if (dispatched) summary.dispatchedReminders += 1;
        }

        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'r1_reminder_failed', { commitmentId: row.commitment_id, error: err.message });
      } finally {
        conn.release();
      }
    }

    // Also notify Faculty Admin, HOD, and Management ~3 days prior for open complaints
    // carrying an AI-assigned deadline before a commitment row is created.
    if (!Array.isArray(scope?.commitmentIds)) {
      await this._processR1ComplaintAiDeadlines(dbPool, policy, summary);
    }
  }

  static async _processR1ComplaintAiDeadlines(dbPool, policy, summary) {
    let candidates = [];
    try {
      const [rows] = await dbPool.query(
        `SELECT
           c.id AS complaint_id,
           c.complaint_code,
           c.department_id,
           sh.remarks AS initial_remarks
         FROM complaints c
         JOIN complaint_status_history sh
           ON sh.complaint_id = c.id AND sh.previous_status IS NULL
         WHERE c.status NOT IN ('resolved', 'closed', 'rejected')
           AND (sh.remarks LIKE '%AI-assigned deadline:%' OR sh.remarks LIKE '%Requested deadline:%')
           AND NOT EXISTS (
             SELECT 1 FROM commitments cm WHERE cm.complaint_id = c.id
           )`
      );
      candidates = Array.isArray(rows) ? rows : [];
    } catch {
      return;
    }

    const nowMs = Date.now();
    const windowMs = policy.REMINDER_DEADLINE_HOURS * 60 * 60 * 1000;

    for (const row of candidates) {
      const extracted = extractDeadlineFromStatusRemarks(row.initial_remarks);
      if (!extracted) continue;
      const normalized = extracted.includes(' ') && !extracted.includes('T') ? `${extracted.replace(' ', 'T')}Z` : extracted;
      const deadlineDate = new Date(normalized);
      if (Number.isNaN(deadlineDate.getTime())) continue;

      const msLeft = deadlineDate.getTime() - nowMs;
      if (msLeft <= 0 || msLeft > windowMs) continue;

      summary.eligibleReminders += 1;
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const recipients = new Set();
        if (row.department_id) {
          const { recipientIds } = await this._resolveDepartmentRecipients(conn, row.department_id);
          for (const hodId of recipientIds) recipients.add(Number(hodId));
        }
        const oversightIds = await this._getActiveUsersByRoles(conn, ['Faculty Admin', 'Management']);
        for (const oversightId of oversightIds) recipients.add(Number(oversightId));

        const hoursLeft = Math.max(1, Math.ceil(msLeft / (60 * 60 * 1000)));
        const daysLabel = hoursLeft >= 24 ? `${Math.ceil(hoursLeft / 24)} day(s)` : `${hoursLeft} hour(s)`;
        const referenceAt = deadlineDate.toISOString().slice(0, 19).replace('T', ' ');

        for (const recipientId of recipients) {
          const dispatched = await this._dispatchReminderAtomic(conn, {
            reminderType: 'deadline_reminder_approaching',
            entityType: 'complaint',
            entityId: row.complaint_id,
            referenceAt,
            recipientUserId: recipientId,
            complaintId: row.complaint_id,
            commitmentId: null,
            title: '3-Day Deadline Reminder',
            message: `Complaint ${row.complaint_code || row.complaint_id} has an AI-assigned deadline due in ~${daysLabel} (${policy.REMINDER_DEADLINE_HOURS}h window).`
          });
          if (dispatched) summary.dispatchedReminders += 1;
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'r1_complaint_ai_reminder_failed', { complaintId: row.complaint_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  static async _processR2PendingExtensions(dbPool, policy, summary, scope = null) {
    const idFilter = this._buildIdFilter('de.id', scope?.extensionIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT
         de.id AS extension_id,
         de.commitment_id,
         de.requested_at,
         cm.complaint_id,
         COALESCE(c.department_id, cm.responsible_department_id) AS department_id,
         c.complaint_code
       FROM deadline_extensions de
       JOIN commitments cm ON de.commitment_id = cm.id
       JOIN complaints c ON cm.complaint_id = c.id
       WHERE de.approval_status = 'pending'
         AND de.requested_at <= DATE_SUB(NOW(), INTERVAL ? HOUR)${idFilter.clause}`,
      [policy.REMINDER_EXTENSION_HOURS, ...idFilter.params]
    );

    summary.eligibleReminders += candidates.length;

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT id, approval_status, requested_at
           FROM deadline_extensions
           WHERE id = ? AND approval_status = 'pending'
           FOR UPDATE SKIP LOCKED`,
          [row.extension_id]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        const { recipientIds } = await this._resolveDepartmentRecipients(conn, row.department_id);
        for (const recipientId of recipientIds) {
          const dispatched = await this._dispatchReminderAtomic(conn, {
            reminderType: 'extension_review_reminder',
            entityType: 'extension',
            entityId: row.extension_id,
            referenceAt: locked[0].requested_at,
            recipientUserId: recipientId,
            complaintId: row.complaint_id,
            commitmentId: row.commitment_id,
            title: 'Pending Extension Review Reminder',
            message: `Deadline extension request #${row.extension_id} for complaint ${row.complaint_code || row.complaint_id} has been pending for over ${policy.REMINDER_EXTENSION_HOURS} hours.`
          });
          if (dispatched) summary.dispatchedReminders += 1;
        }

        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'r2_reminder_failed', { extensionId: row.extension_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  static async _processR3PendingVerifications(dbPool, policy, summary, scope = null) {
    const idFilter = this._buildIdFilter('r.id', scope?.resolutionIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT
         r.id AS resolution_id,
         r.submitted_at,
         c.id AS complaint_id,
         c.complaint_code,
         c.student_id
       FROM resolutions r
       JOIN complaints c ON r.complaint_id = c.id
       WHERE c.status = 'awaiting_verification'
         AND r.status = 'submitted'
         AND r.submitted_at <= DATE_SUB(NOW(), INTERVAL ? HOUR)${idFilter.clause}`,
      [policy.REMINDER_VERIFICATION_HOURS, ...idFilter.params]
    );

    summary.eligibleReminders += candidates.length;

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT r.id, r.submitted_at, c.status AS complaint_status, c.student_id
           FROM resolutions r
           JOIN complaints c ON r.complaint_id = c.id
           WHERE r.id = ? AND r.status = 'submitted' AND c.status = 'awaiting_verification'
           FOR UPDATE SKIP LOCKED`,
          [row.resolution_id]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        const dispatched = await this._dispatchReminderAtomic(conn, {
          reminderType: 'verification_reminder',
          entityType: 'resolution',
          entityId: row.resolution_id,
          referenceAt: locked[0].submitted_at,
          recipientUserId: locked[0].student_id,
          complaintId: row.complaint_id,
          commitmentId: null,
          title: 'Resolution Verification Reminder',
          message: `Please review and verify the submitted resolution for complaint ${row.complaint_code || row.complaint_id}.`
        });

        await conn.commit();
        if (dispatched) summary.dispatchedReminders += 1;
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'r3_reminder_failed', { resolutionId: row.resolution_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  static async _processE1OverdueAndLevel1(dbPool, summary, scope = null) {
    const idFilter = this._buildIdFilter('cm.id', scope?.commitmentIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT
         cm.id AS commitment_id,
         cm.complaint_id,
         cm.current_deadline,
         c.complaint_code,
         COALESCE(c.department_id, cm.responsible_department_id) AS department_id,
         COALESCE(c.department_id, cm.responsible_department_id) AS department_id,
         COALESCE(
           (SELECT ca.assigned_to
            FROM complaint_assignments ca
            WHERE ca.complaint_id = cm.complaint_id AND ca.unassigned_at IS NULL
            ORDER BY ca.assigned_at DESC
            LIMIT 1),
           cm.responsible_user_id
         ) AS staff_user_id
       FROM commitments cm
       JOIN complaints c ON cm.complaint_id = c.id
       WHERE cm.status = 'active'
         AND cm.current_deadline < NOW()${idFilter.clause}`,
      idFilter.params
    );

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT id, status, current_deadline
           FROM commitments
           WHERE id = ? AND status = 'active' AND current_deadline < NOW()
           FOR UPDATE SKIP LOCKED`,
          [row.commitment_id]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        await conn.query(`UPDATE commitments SET status = 'overdue' WHERE id = ?`, [row.commitment_id]);
        summary.overdueTransitions += 1;

        await AuditService.logEvent(conn, {
          actorUserId: null,
          entityType: 'commitment',
          entityId: row.commitment_id,
          action: 'commitment_marked_overdue',
          oldValues: { status: 'active' },
          newValues: { status: 'overdue', current_deadline: locked[0].current_deadline }
        });

        const { recipientIds, usedFallback } = await this._resolveDepartmentRecipients(conn, row.department_id);
        const primaryEscTarget = recipientIds[0] || row.staff_user_id;

        let escalationId = null;
        try {
          const [escRes] = await conn.query(
            `INSERT INTO escalations
              (commitment_id, complaint_id, escalated_to, escalated_by, escalation_level, reason, status)
             VALUES (?, ?, ?, NULL, 1, ?, 'open')`,
            [
              row.commitment_id,
              row.complaint_id,
              primaryEscTarget,
              `Commitment #${row.commitment_id} exceeded its current deadline (${locked[0].current_deadline}).`
            ]
          );
          escalationId = escRes.insertId;
          summary.escalationsCreated += 1;
        } catch (escErr) {
          if (escErr?.code !== 'ER_DUP_ENTRY') throw escErr;
        }

        if (escalationId) {
          await AuditService.logEvent(conn, {
            actorUserId: null,
            entityType: 'escalation',
            entityId: escalationId,
            action: 'escalation_created',
            oldValues: null,
            newValues: {
              commitment_id: row.commitment_id,
              complaint_id: row.complaint_id,
              escalation_level: 1,
              escalated_to: primaryEscTarget,
              fallback_to_admin: usedFallback
            }
          });
        }

        // Notify current responsible staff member (deduplicated via reminder_dispatches)
        if (row.staff_user_id) {
          await this._dispatchReminderAtomic(conn, {
            reminderType: 'commitment_overdue',
            entityType: 'commitment',
            entityId: row.commitment_id,
            referenceAt: locked[0].current_deadline,
            recipientUserId: row.staff_user_id,
            complaintId: row.complaint_id,
            commitmentId: row.commitment_id,
            title: 'Commitment Overdue',
            message: `Commitment #${row.commitment_id} for complaint ${row.complaint_code || row.complaint_id} has passed its deadline and is now marked overdue.`
          });
        }

        // Notify current HOD (or fallback active Administrators)
        for (const recipientId of recipientIds) {
          if (recipientId === row.staff_user_id) continue;
          await NotificationService.createNotification(
            {
              recipient_user_id: recipientId,
              complaint_id: row.complaint_id,
              commitment_id: row.commitment_id,
              notification_type: 'escalation_level_1',
              title: 'Level-1 Escalation: Overdue Commitment',
              message: `Commitment #${row.commitment_id} for complaint ${row.complaint_code || row.complaint_id} is overdue and escalated (Level 1).`
            },
            conn
          );
        }

        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'e1_escalation_failed', { commitmentId: row.commitment_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  static async _notifyReassignedOverdueCommitments(dbPool, summary, scope = null) {
    const idFilter = this._buildIdFilter('cm.id', scope?.commitmentIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT DISTINCT
         cm.id AS commitment_id,
         cm.complaint_id,
         cm.current_deadline,
         c.complaint_code,
         ca.assigned_to AS current_assignee_id
       FROM commitments cm
       JOIN complaints c ON cm.complaint_id = c.id
       JOIN escalations e ON e.commitment_id = cm.id AND e.status IN ('open', 'acknowledged')
       JOIN complaint_assignments ca ON ca.complaint_id = cm.complaint_id AND ca.unassigned_at IS NULL
       WHERE cm.status = 'overdue'${idFilter.clause}
         AND NOT EXISTS (
           SELECT 1
           FROM reminder_dispatches rd
           WHERE rd.reminder_type = 'commitment_overdue'
             AND rd.entity_type = 'commitment'
             AND rd.entity_id = cm.id
             AND rd.reference_at = cm.current_deadline
             AND rd.recipient_user_id = ca.assigned_to
         )`,
      idFilter.params
    );

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT id, status, current_deadline
           FROM commitments
           WHERE id = ? AND status = 'overdue'
           FOR UPDATE SKIP LOCKED`,
          [row.commitment_id]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        const dispatched = await this._dispatchReminderAtomic(conn, {
          reminderType: 'commitment_overdue',
          entityType: 'commitment',
          entityId: row.commitment_id,
          referenceAt: locked[0].current_deadline,
          recipientUserId: row.current_assignee_id,
          complaintId: row.complaint_id,
          commitmentId: row.commitment_id,
          title: 'Overdue Commitment Reassigned to You',
          message: `Commitment #${row.commitment_id} for complaint ${row.complaint_code || row.complaint_id} is overdue and currently assigned to you.`
        });

        await conn.commit();
        if (dispatched) summary.dispatchedReminders += 1;
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'reassigned_overdue_notify_failed', { commitmentId: row.commitment_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  static async _processE2Level2Escalations(dbPool, policy, summary, scope = null) {
    const idFilter = this._buildIdFilter('cm.id', scope?.commitmentIds);
    if (idFilter.skip) return;

    const [candidates] = await dbPool.query(
      `SELECT
         e.id AS l1_escalation_id,
         e.commitment_id,
         e.complaint_id,
         e.created_at AS l1_created_at,
         c.complaint_code
       FROM escalations e
       JOIN commitments cm ON e.commitment_id = cm.id
       JOIN complaints c ON e.complaint_id = c.id
       WHERE e.escalation_level = 1
         AND e.status = 'open'
         AND cm.status = 'overdue'
         AND e.created_at <= DATE_SUB(NOW(), INTERVAL ? HOUR)${idFilter.clause}
         AND NOT EXISTS (
           SELECT 1
           FROM escalations e2
           WHERE e2.commitment_id = e.commitment_id
             AND e2.escalation_level = 2
             AND e2.created_at >= e.created_at
         )`,
      [policy.ESCALATION_LEVEL2_HOURS, ...idFilter.params]
    );

    for (const row of candidates) {
      const conn = await dbPool.getConnection();
      try {
        await conn.beginTransaction();
        const [locked] = await conn.query(
          `SELECT e.id, e.status, cm.status AS commitment_status
           FROM escalations e
           JOIN commitments cm ON e.commitment_id = cm.id
           WHERE e.id = ? AND e.status = 'open' AND cm.status = 'overdue'
           FOR UPDATE SKIP LOCKED`,
          [row.l1_escalation_id]
        );
        if (!locked || locked.length === 0) {
          await conn.rollback();
          continue;
        }

        const adminIds = await this._getActiveAdmins(conn);
        if (adminIds.length === 0) {
          await conn.rollback();
          continue;
        }

        let l2Id = null;
        try {
          const [escRes] = await conn.query(
            `INSERT INTO escalations
              (commitment_id, complaint_id, escalated_to, escalated_by, escalation_level, reason, status)
             VALUES (?, ?, ?, NULL, 2, ?, 'open')`,
            [
              row.commitment_id,
              row.complaint_id,
              adminIds[0],
              `Level-1 escalation #${row.l1_escalation_id} remained unacknowledged for over ${policy.ESCALATION_LEVEL2_HOURS} hours.`
            ]
          );
          l2Id = escRes.insertId;
          summary.escalationsCreated += 1;
        } catch (escErr) {
          if (escErr?.code !== 'ER_DUP_ENTRY') throw escErr;
        }

        if (l2Id) {
          await AuditService.logEvent(conn, {
            actorUserId: null,
            entityType: 'escalation',
            entityId: l2Id,
            action: 'escalation_created',
            oldValues: null,
            newValues: {
              commitment_id: row.commitment_id,
              complaint_id: row.complaint_id,
              escalation_level: 2,
              l1_escalation_id: row.l1_escalation_id
            }
          });

          for (const adminId of adminIds) {
            await NotificationService.createNotification(
              {
                recipient_user_id: adminId,
                complaint_id: row.complaint_id,
                commitment_id: row.commitment_id,
                notification_type: 'escalation_level_2',
                title: 'Level-2 Escalation: Unacknowledged Overdue Commitment',
                message: `Commitment #${row.commitment_id} (complaint ${row.complaint_code || row.complaint_id}) has been escalated to Level 2 after remaining unacknowledged.`
              },
              conn
            );
          }
        }

        await conn.commit();
      } catch (err) {
        await conn.rollback().catch(() => {});
        summary.failures += 1;
        logStructured('error', 'e2_escalation_failed', { l1EscalationId: row.l1_escalation_id, error: err.message });
      } finally {
        conn.release();
      }
    }
  }

  /**
   * Executes a single scheduler tick guarded by a MySQL advisory lock.
   * Ensures only one backend instance processes a tick at a time.
   */
  static async runSchedulerTick(dbPool = pool, policyOverride = null, scope = null) {
    const policy = policyOverride || loadEscalationPolicy();
    const summary = {
      acquired: false,
      eligibleReminders: 0,
      dispatchedReminders: 0,
      overdueTransitions: 0,
      escalationsCreated: 0,
      failures: 0
    };

    let lockConn = null;
    try {
      lockConn = await dbPool.getConnection();
    } catch (connErr) {
      summary.failures += 1;
      logStructured('error', 'scheduler_db_connection_failed', { error: connErr.message });
      return summary;
    }

    try {
      const [lockRows] = await lockConn.query('SELECT GET_LOCK(?, 0) AS acquired', [ADVISORY_LOCK_NAME]);
      const acquired = Number(lockRows?.[0]?.acquired) === 1;
      if (!acquired) {
        logStructured('info', 'scheduler_lock_skipped', { lock: ADVISORY_LOCK_NAME });
        return summary;
      }

      summary.acquired = true;
      logStructured('info', 'scheduler_tick_started', { lock: ADVISORY_LOCK_NAME });

      await this._processR1ApproachingDeadlines(dbPool, policy, summary, scope);
      await this._processR2PendingExtensions(dbPool, policy, summary, scope);
      await this._processR3PendingVerifications(dbPool, policy, summary, scope);
      await this._processE1OverdueAndLevel1(dbPool, summary, scope);
      await this._notifyReassignedOverdueCommitments(dbPool, summary, scope);
      await this._processE2Level2Escalations(dbPool, policy, summary, scope);

      logStructured('info', 'scheduler_tick_completed', summary);
      return summary;
    } catch (err) {
      summary.failures += 1;
      logStructured('error', 'scheduler_tick_error', { error: err.message });
      return summary;
    } finally {
      if (summary.acquired) {
        try {
          await lockConn.query('SELECT RELEASE_LOCK(?)', [ADVISORY_LOCK_NAME]);
          logStructured('info', 'scheduler_lock_released', { lock: ADVISORY_LOCK_NAME });
        } catch (relErr) {
          logStructured('error', 'scheduler_lock_release_failed', { error: relErr.message });
        }
      }
      lockConn.release();
    }
  }

  static startScheduler(dbPool = pool) {
    if (this._intervalId) {
      return false; // Prevent duplicate intervals in same process
    }

    const policy = loadEscalationPolicy();
    if (process.env.NODE_ENV === 'test' || policy.DISABLE_SCHEDULER) {
      logStructured('info', 'scheduler_disabled', {
        nodeEnv: process.env.NODE_ENV,
        disableScheduler: policy.DISABLE_SCHEDULER
      });
      return false;
    }

    this._isShuttingDown = false;
    const triggerTick = () => {
      if (this._isShuttingDown || this._inFlightPromise) return;
      this._inFlightPromise = this.runSchedulerTick(dbPool, policy)
        .finally(() => {
          this._inFlightPromise = null;
        });
    };

    // Run first eligible tick immediately on startup without manual API call
    triggerTick();
    this._intervalId = setInterval(triggerTick, policy.SCHEDULER_INTERVAL_MS);
    if (typeof this._intervalId.unref === 'function') {
      this._intervalId.unref();
    }

    logStructured('info', 'scheduler_started', { intervalMs: policy.SCHEDULER_INTERVAL_MS });
    return true;
  }

  static async stopScheduler() {
    this._isShuttingDown = true;
    if (this._intervalId) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
    if (this._inFlightPromise) {
      await this._inFlightPromise;
    }
    logStructured('info', 'scheduler_stopped');
  }
}
