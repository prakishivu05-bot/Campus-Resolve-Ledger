import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';
import { assertComplaintReadAccess } from '../utils/complaint-access.js';
import { canViewConfidentialReporter } from '../utils/confidentiality.js';
import { NotificationService } from './notification.service.js';
import {
  isFacultyAdminRole,
  isFacultyRole,
  isHodRole,
  normalizeCanonicalRole,
  CANONICAL_ROLES
} from '../utils/roles.js';
import { JourneyTrackerService } from './journey-tracker.service.js';

export const openReopenSchema = z
  .object({
    reason: z.string().trim().min(5, 'Reopening reason must be at least 5 characters.').max(2000)
  })
  .strict();

export const facultyInspectionSchema = z
  .object({
    inspection_result: z.enum(['confirmed_unresolved', 'already_resolved_not_genuine']),
    explanation: z.string().trim().min(10, 'Inspection explanation must be at least 10 characters.').max(2000),
    evidence_summary: z.string().trim().max(1000).optional().default('')
  })
  .strict();

export const adminDisputeDecisionSchema = z
  .object({
    decision: z.enum(['continue_workflow', 'closed_false_dispute']),
    closure_reason: z.string().trim().min(10, 'Decision reason must be at least 10 characters.').max(2000)
  })
  .strict();

export class ReopenDisputeService {
  constructor(dbPool = pool) {
    this.dbPool = dbPool;
  }

  async _withTx(fn) {
    const conn = await this.dbPool.getConnection();
    try {
      await conn.beginTransaction();
      const res = await fn(conn);
      await conn.commit();
      return res;
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  }

  async openDisputeCycle(complaintId, payload, user, ipAddress = null) {
    const isStudent = normalizeCanonicalRole(user?.role) === CANONICAL_ROLES.STUDENT;
    if (!isStudent && !isHodRole(user?.role) && !isFacultyRole(user?.role)) {
      throw ApiError.forbidden('Only the complaint reporter or HOD can initiate a reopening cycle.');
    }
    const parsed = openReopenSchema.parse(payload || {});

    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query(
        `SELECT c.*, ca.assigned_to AS current_assigned_to
         FROM complaints c
         LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
         WHERE c.id = ? FOR UPDATE`,
        [complaintId]
      );
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');

      const reporterId = Number(complaint.reporter_user_id || complaint.student_id);
      if (isStudent && reporterId !== Number(user.id)) {
        throw ApiError.notFound('Complaint not found.');
      }

      const allowedStatuses = new Set(['awaiting_verification', 'resolved', 'closed']);
      if (!allowedStatuses.has(String(complaint.status || '').toLowerCase())) {
        throw ApiError.conflict(`Complaint in status '${complaint.status}' cannot be reopened.`);
      }

      const [maxCycleRows] = await conn.query(
        'SELECT COALESCE(MAX(cycle_number), 0) AS max_cycle FROM complaint_reopen_cycles WHERE complaint_id = ?',
        [complaintId]
      );
      const nextCycle = Number(maxCycleRows?.[0]?.max_cycle || 0) + 1;

      await conn.query(
        `INSERT INTO complaint_reopen_cycles
          (complaint_id, cycle_number, reopened_by, reopen_reason, assigned_faculty_id)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, nextCycle, user.id, parsed.reason, complaint.current_assigned_to || null]
      );

      await conn.query(
        "UPDATE complaints SET status = 'reopened', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        [complaintId]
      );

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, 'reopened', ?, ?)`,
        [complaintId, complaint.status, user.id, `Reopened (Cycle #${nextCycle}): ${parsed.reason}`]
      );

      await JourneyTrackerService.recordTransition(conn, {
        complaintId,
        previousStatus: complaint.status,
        newStatus: 'reopened',
        previousOwnerId: complaint.current_assigned_to || null,
        newOwnerId: null,
        performedBy: user.id,
        reason: parsed.reason,
        reopeningCycleNumber: nextCycle,
        stageKey: 'reopened'
      });

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'complaint_reopened_cycle',
        oldValues: { status: complaint.status },
        newValues: { status: 'reopened', cycle_number: nextCycle },
        ipAddress
      });

      return {
        complaintId,
        complaintCode: complaint.complaint_code,
        cycleNumber: nextCycle,
        departmentId: complaint.department_id,
        status: 'reopened'
      };
    });

    // Notify Faculty Admin & Department HOD
    const [notifyTargets] = await this.dbPool.query(
      `SELECT u.id
       FROM users u
       JOIN roles r ON u.role_id = r.id
       WHERE u.is_active = 1
         AND (r.role_name = 'Faculty Admin'
              OR (r.role_name IN ('HOD', 'Department Head') AND u.department_id = ?))`,
      [txResult.departmentId || 0]
    ).catch(() => [[]]);

    for (const row of notifyTargets || []) {
      await NotificationService.createNotification({
        recipient_user_id: row.id,
        complaint_id: complaintId,
        notification_type: 'complaint_reopened',
        title: `Complaint Reopened (Cycle #${txResult.cycleNumber})`,
        message: `Complaint ${txResult.complaintCode || `#${complaintId}`} was reopened: ${parsed.reason}`
      }, null, this.dbPool).catch(() => {});
    }

    return txResult;
  }

  /**
   * Faculty submits verification inspection findings for a reopened complaint.
   * Faculty CANNOT close complaints directly through this process.
   */
  async submitFacultyInspection(complaintId, payload, user, ipAddress = null) {
    if (!isFacultyRole(user?.role)) {
      throw ApiError.forbidden('Only assigned Faculty can submit reopening inspection findings.');
    }
    const parsed = facultyInspectionSchema.parse(payload || {});

    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query(
        `SELECT c.*, ca.assigned_to AS current_assigned_to
         FROM complaints c
         LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
         WHERE c.id = ? FOR UPDATE`,
        [complaintId]
      );
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (Number(complaint.current_assigned_to) !== Number(user.id)) {
        throw ApiError.forbidden('Only the currently assigned Faculty member can submit inspection verification.');
      }
      if (!['reopened', 'assigned', 'in_progress'].includes(String(complaint.status || '').toLowerCase())) {
        throw ApiError.conflict(`Complaint in status '${complaint.status}' is not in an active reopening review.`);
      }

      const [cycleRows] = await conn.query(
        `SELECT * FROM complaint_reopen_cycles
         WHERE complaint_id = ? AND admin_decision = 'pending'
         ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE`,
        [complaintId]
      );
      const cycle = cycleRows?.[0];
      if (!cycle) {
        throw ApiError.conflict('No pending reopening cycle found for this complaint.');
      }

      await conn.query(
        `UPDATE complaint_reopen_cycles
         SET assigned_faculty_id = ?,
             faculty_inspection_result = ?,
             faculty_explanation = ?,
             faculty_evidence_summary = ?,
             faculty_verified_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          user.id,
          parsed.inspection_result,
          parsed.explanation,
          parsed.evidence_summary || null,
          cycle.id
        ]
      );

      await JourneyTrackerService.recordTransition(conn, {
        complaintId,
        previousStatus: complaint.status,
        newStatus: complaint.status,
        previousOwnerId: user.id,
        newOwnerId: null,
        performedBy: user.id,
        reason: `Faculty Reverification (${parsed.inspection_result}): ${parsed.explanation}`,
        evidenceRef: parsed.evidence_summary || null,
        reopeningCycleNumber: cycle.cycle_number,
        stageKey: 'reverification'
      });

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint_reopen_cycle',
        entityId: cycle.id,
        action: 'faculty_reopen_inspection_submitted',
        oldValues: { faculty_inspection_result: cycle.faculty_inspection_result },
        newValues: { faculty_inspection_result: parsed.inspection_result },
        ipAddress
      });

      return {
        cycleId: cycle.id,
        cycleNumber: cycle.cycle_number,
        complaintId,
        complaintCode: complaint.complaint_code,
        inspectionResult: parsed.inspection_result,
        verifiedAt: new Date().toISOString()
      };
    });

    // Notify Faculty Admin for final administrative decision
    const [adminRows] = await this.dbPool.query(
      `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id
       WHERE u.is_active = 1 AND r.role_name = 'Faculty Admin'`
    ).catch(() => [[]]);

    for (const row of adminRows || []) {
      await NotificationService.createNotification({
        recipient_user_id: row.id,
        complaint_id: complaintId,
        notification_type: 'reopen_verification_submitted',
        title: 'Faculty Reopening Verification Submitted',
        message: `Faculty submitted '${txResult.inspectionResult}' for ${txResult.complaintCode || `#${complaintId}`} (Cycle #${txResult.cycleNumber}). Review required.`
      }, null, this.dbPool).catch(() => {});
    }

    return txResult;
  }

  /**
   * Faculty Admin reviews recorded Faculty inspection & decides whether to
   * close a false dispute or continue the reopening workflow.
   */
  async decideDispute(complaintId, payload, user, ipAddress = null) {
    if (!isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only Faculty Admin can make the final decision on a reopened dispute.');
    }
    const parsed = adminDisputeDecisionSchema.parse(payload || {});

    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (String(complaint.status || '').toLowerCase() === 'closed') {
        throw ApiError.conflict('Complaint is already closed; duplicate closure is not permitted.');
      }

      const [cycleRows] = await conn.query(
        `SELECT * FROM complaint_reopen_cycles
         WHERE complaint_id = ? AND admin_decision = 'pending'
         ORDER BY cycle_number DESC LIMIT 1 FOR UPDATE`,
        [complaintId]
      );
      const cycle = cycleRows?.[0];
      if (!cycle) {
        throw ApiError.conflict('No pending reopening cycle exists for this complaint.');
      }
      if (cycle.faculty_inspection_result === 'pending') {
        throw ApiError.conflict('Faculty inspection verification must be recorded before Faculty Admin can decide.');
      }
      if (
        parsed.decision === 'closed_false_dispute' &&
        cycle.faculty_inspection_result !== 'already_resolved_not_genuine'
      ) {
        throw ApiError.conflict(
          'Cannot close as a false dispute when Faculty verification confirmed the issue remains unresolved.'
        );
      }

      const nextStatus = parsed.decision === 'closed_false_dispute' ? 'closed' : 'admin_verified';

      await conn.query(
        `UPDATE complaint_reopen_cycles
         SET admin_decision = ?,
             admin_decided_by = ?,
             admin_closure_reason = ?,
             admin_decided_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [parsed.decision, user.id, parsed.closure_reason, cycle.id]
      );

      await conn.query(
        `UPDATE complaints
         SET status = ?,
             closed_at = CASE WHEN ? = 'closed' THEN CURRENT_TIMESTAMP ELSE closed_at END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextStatus, nextStatus, complaintId]
      );

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [
          complaintId,
          complaint.status,
          nextStatus,
          user.id,
          `Faculty Admin (${parsed.decision}): ${parsed.closure_reason}`
        ]
      );

      await JourneyTrackerService.recordTransition(conn, {
        complaintId,
        previousStatus: complaint.status,
        newStatus: nextStatus,
        previousOwnerId: cycle.assigned_faculty_id || null,
        newOwnerId: user.id,
        performedBy: user.id,
        reason: parsed.closure_reason,
        evidenceRef: cycle.faculty_evidence_summary || null,
        reopeningCycleNumber: cycle.cycle_number,
        stageKey: nextStatus === 'closed' ? 'final_closure' : 'faculty_admin_verification'
      });

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint_reopen_cycle',
        entityId: cycle.id,
        action: `faculty_admin_${parsed.decision}`,
        oldValues: { status: complaint.status, admin_decision: 'pending' },
        newValues: { status: nextStatus, admin_decision: parsed.decision },
        ipAddress
      });

      return {
        cycleId: cycle.id,
        cycleNumber: cycle.cycle_number,
        complaintId,
        complaintCode: complaint.complaint_code,
        reporterUserId: complaint.reporter_user_id || complaint.student_id,
        decision: parsed.decision,
        status: nextStatus
      };
    });

    await NotificationService.createNotification({
      recipient_user_id: txResult.reporterUserId,
      complaint_id: complaintId,
      notification_type: 'complaint_status_updated',
      title:
        txResult.decision === 'closed_false_dispute'
          ? 'Dispute Reviewed & Complaint Closed'
          : 'Reopened Complaint Continuing Workflow',
      message:
        txResult.decision === 'closed_false_dispute'
          ? `Your dispute on ${txResult.complaintCode || `#${complaintId}`} was reviewed with verification evidence and closed: ${parsed.closure_reason}`
          : `Your reopening on ${txResult.complaintCode || `#${complaintId}`} was confirmed and routed forward: ${parsed.closure_reason}`
    }, null, this.dbPool).catch(() => {});

    return txResult;
  }

  async listCycles(complaintId, user) {
    const complaint = await assertComplaintReadAccess(this.dbPool, complaintId, user);
    const allowReporterIdentity = canViewConfidentialReporter(complaint, user);
    try {
      const [rows] = await this.dbPool.query(
        `SELECT rc.*,
                u_reopen.full_name AS reopened_by_name,
                u_fac.full_name AS assigned_faculty_name,
                u_adm.full_name AS admin_decided_by_name
         FROM complaint_reopen_cycles rc
         LEFT JOIN users u_reopen ON rc.reopened_by = u_reopen.id
         LEFT JOIN users u_fac ON rc.assigned_faculty_id = u_fac.id
         LEFT JOIN users u_adm ON rc.admin_decided_by = u_adm.id
         WHERE rc.complaint_id = ?
         ORDER BY rc.cycle_number ASC`,
        [complaintId]
      );
      const list = rows || [];
      if (allowReporterIdentity) {
        return list;
      }
      return list.map((row) => ({
        ...row,
        reopened_by: null,
        reopened_by_name: 'Confidential Reporter'
      }));
    } catch {
      return [];
    }
  }
}
