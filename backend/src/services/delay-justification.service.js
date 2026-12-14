import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { JourneyTrackerService } from './journey-tracker.service.js';
import { isHodRole, normalizeCanonicalRole, CANONICAL_ROLES } from '../utils/roles.js';
import { assertComplaintReadAccess } from '../utils/complaint-access.js';

export const delayJustificationSchema = z
  .object({
    delay_reason: z.string().trim().min(5, 'Reason for delay is required (min 5 chars).').max(2000),
    current_progress: z.string().trim().min(5, 'Current progress is required (min 5 chars).').max(2000),
    remaining_work: z.string().trim().min(5, 'Remaining work is required (min 5 chars).').max(2000),
    revised_expected_date: z.string().trim().min(4, 'Revised expected completion date is required.'),
    evidence_notes: z.string().trim().max(1000).optional().default('')
  })
  .strict();

export class DelayJustificationService {
  constructor(dbPool = pool) {
    this.dbPool = dbPool;
  }

  /**
   * HOD records a formal delay justification without automatically extending the deadline.
   */
  async submitDelayJustification(complaintId, payload, user, ipAddress = null) {
    if (!isHodRole(user?.role)) {
      throw ApiError.forbidden('Only HOD can submit a formal deadline delay justification.');
    }
    const parsed = delayJustificationSchema.parse(payload || {});
    const parsedDate = new Date(parsed.revised_expected_date);
    if (Number.isNaN(parsedDate.getTime())) {
      throw ApiError.badRequest('Revised expected completion date is invalid.');
    }
    const mysqlRevised = parsedDate.toISOString().slice(0, 19).replace('T', ' ');

    const conn = await this.dbPool.getConnection();
    let result;
    try {
      await conn.beginTransaction();

      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = compRows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (!user.department_id || Number(complaint.department_id) !== Number(user.department_id)) {
        throw ApiError.forbidden('HOD can only justify delays for complaints in their own department.');
      }

      const [commRows] = await conn.query(
        'SELECT id, original_deadline, current_deadline FROM commitments WHERE complaint_id = ? ORDER BY id DESC LIMIT 1',
        [complaintId]
      );
      const commitment = commRows?.[0] || null;

      const [ins] = await conn.query(
        `INSERT INTO deadline_delay_justifications
          (complaint_id, commitment_id, submitted_by, delay_reason, current_progress, remaining_work, revised_expected_date, evidence_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          complaintId,
          commitment?.id || null,
          user.id,
          parsed.delay_reason,
          parsed.current_progress,
          parsed.remaining_work,
          mysqlRevised,
          parsed.evidence_notes || null
        ]
      );

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [
          complaintId,
          complaint.status,
          complaint.status,
          user.id,
          `Delay Justification: ${parsed.delay_reason} (Revised expected: ${parsedDate.toISOString().slice(0, 10)})`
        ]
      );

      await JourneyTrackerService.recordTransition(conn, {
        complaintId,
        previousStatus: complaint.status,
        newStatus: complaint.status,
        previousOwnerId: user.id,
        newOwnerId: user.id,
        performedBy: user.id,
        reason: `Delay Justification: ${parsed.delay_reason} | Progress: ${parsed.current_progress} | Remaining: ${parsed.remaining_work}`,
        evidenceRef: parsed.evidence_notes || null,
        stageKey: 'in_progress'
      });

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'deadline_delay_justification',
        entityId: ins.insertId,
        action: 'delay_justification_submitted',
        newValues: {
          complaint_id: complaintId,
          commitment_id: commitment?.id || null,
          revised_expected_date: mysqlRevised
        },
        ipAddress
      });

      await conn.commit();
      result = {
        id: ins.insertId,
        complaintId,
        complaintCode: complaint.complaint_code,
        commitmentId: commitment?.id || null,
        originalDeadline: commitment?.original_deadline || null,
        currentDeadline: commitment?.current_deadline || null,
        revisedExpectedDate: parsedDate.toISOString(),
        reporterUserId: complaint.reporter_user_id || complaint.student_id
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }

    // Notify reporter + Faculty Admin + Management
    const msg = `HOD submitted a delay justification for ${result.complaintCode || `#${complaintId}`}: ${parsed.delay_reason} (Revised expected: ${parsedDate.toLocaleDateString('en-GB')}).`;
    await NotificationService.createNotification({
      recipient_user_id: result.reporterUserId,
      complaint_id: complaintId,
      notification_type: 'delay_justification_recorded',
      title: 'Complaint Delay Justification Update',
      message: msg
    }, null, this.dbPool).catch(() => {});

    const [oversight] = await this.dbPool.query(
      `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id
       WHERE u.is_active = 1 AND r.role_name IN ('Faculty Admin', 'Management')`
    ).catch(() => [[]]);
    for (const row of oversight || []) {
      await NotificationService.createNotification({
        recipient_user_id: row.id,
        complaint_id: complaintId,
        notification_type: 'delay_justification_recorded',
        title: 'HOD Delay Justification Recorded',
        message: msg
      }, null, this.dbPool).catch(() => {});
    }

    return result;
  }

  async listDelayJustifications(complaintId, user) {
    const role = normalizeCanonicalRole(user?.role);
    if (!role) throw ApiError.unauthorized('Authentication required.');
    await assertComplaintReadAccess(this.dbPool, complaintId, user);
    try {
      const [rows] = await this.dbPool.query(
        `SELECT ddj.*, u.full_name AS submitted_by_name
         FROM deadline_delay_justifications ddj
         LEFT JOIN users u ON ddj.submitted_by = u.id
         WHERE ddj.complaint_id = ?
         ORDER BY ddj.submitted_at DESC`,
        [complaintId]
      );
      return rows || [];
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146) {
        return [];
      }
      throw err;
    }
  }
}
