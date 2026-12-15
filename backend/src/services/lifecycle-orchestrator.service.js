import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { isFacultyRole } from '../utils/roles.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { LifecyclePolicyService, TARGET_LIFECYCLE_STAGES as S } from './lifecycle-policy.service.js';
import { VerificationHistoryService } from './verification-history.service.js';
import {
  RESOLUTION_UPLOAD_DIR,
  validateAndFinalizeUploadedFiles,
  removeUploadedFiles
} from '../middleware/upload.js';

export const triageDecisionSchema = z
  .object({
    decision: z.enum(['approved', 'rejected', 'reassigned']),
    remarks: z.string().trim().max(2000).optional().default(''),
    expectedStatus: z.string().trim().optional()
  })
  .strict();

export const assignLifecycleSchema = z
  .object({
    assigned_to: z.number().int().positive(),
    remarks: z.string().trim().max(2000).optional().default(''),
    expectedStatus: z.string().trim().optional()
  })
  .strict();

export const resolutionProposalSchema = z
  .object({
    resolution_description: z.string().trim().min(10, 'Resolution description must be at least 10 characters.').max(5000),
    commitment_id: z.number().int().positive().nullable().optional()
  })
  .strict();

export const dualConfirmationSchema = z
  .object({
    decision: z.enum(['accepted', 'disputed']),
    remarks: z.string().trim().max(2000).optional().default('')
  })
  .strict();

export function isLifecycleV2Enabled(env = process.env) {
  return String(env.LIFECYCLE_V2_ENABLED || 'false').trim().toLowerCase() === 'true';
}

/**
 * Deterministic milestone-based progress calculator (never LLM-generated).
 * Preserves historical cycles and handles reopened/rejected states accurately.
 */
export function computeDeterministicLifecycleProgress({
  complaint,
  resolutions = [],
  activeVerifications = []
}) {
  const status = String(complaint?.status || '').toLowerCase();
  const totalCycles = resolutions.length;
  const disputedCycles = resolutions.filter((r) => r.status === 'disputed').length;
  const isSubsequentCycle = disputedCycles > 0;
  const currentCycleNumber = status === S.REOPENED ? totalCycles + 1 : Math.max(totalCycles, 1);

  if (status === S.REJECTED) {
    return {
      stage: 'Rejected',
      progressPercent: 0,
      currentCycleProgress: 0,
      cycleNumber: currentCycleNumber,
      isTerminal: true,
      totalCycles,
      disputedCycles,
      confirmations: null
    };
  }

  if (status === S.CLOSED || status === 'resolved') {
    return {
      stage: 'Dual-Confirmed & Closed',
      progressPercent: 100,
      currentCycleProgress: 100,
      cycleNumber: currentCycleNumber,
      isTerminal: true,
      totalCycles,
      disputedCycles,
      confirmations: { studentAccepted: true, hodAccepted: true }
    };
  }

  if (status === S.AWAITING_CONFIRMATION) {
    const active = activeVerifications.filter((v) => !v.is_legacy);
    const studentAccepted = active.some((v) => v.verifier_role === 'Student' && v.verification_status === 'accepted');
    const hodAccepted = active.some((v) => v.verifier_role === 'Department Head' && v.verification_status === 'accepted');
    const progressPercent = studentAccepted || hodAccepted ? 90 : 80;
    return {
      stage: studentAccepted
        ? 'Awaiting HOD Confirmation'
        : hodAccepted
          ? 'Awaiting Student Confirmation'
          : 'Awaiting Dual Confirmation (Student & HOD)',
      progressPercent,
      currentCycleProgress: progressPercent,
      cycleNumber: currentCycleNumber,
      isTerminal: false,
      totalCycles,
      disputedCycles,
      confirmations: { studentAccepted, hodAccepted }
    };
  }

  if (status === S.REOPENED) {
    return {
      stage: `Reopened (Cycle ${currentCycleNumber} Pending)`,
      progressPercent: 50,
      currentCycleProgress: 50,
      cycleNumber: currentCycleNumber,
      isTerminal: false,
      totalCycles,
      disputedCycles,
      confirmations: { studentAccepted: false, hodAccepted: false }
    };
  }

  if (status === S.IN_PROGRESS) {
    const pct = isSubsequentCycle ? 65 : 60;
    return {
      stage: isSubsequentCycle ? `Re-investigation In Progress (Cycle ${currentCycleNumber})` : 'Staff Investigation In Progress',
      progressPercent: pct,
      currentCycleProgress: pct,
      cycleNumber: currentCycleNumber,
      isTerminal: false,
      totalCycles,
      disputedCycles,
      confirmations: null
    };
  }
  if (status === S.ASSIGNED) {
    const pct = isSubsequentCycle ? 55 : 45;
    return {
      stage: isSubsequentCycle ? `Reassigned for Cycle ${currentCycleNumber}` : 'Assigned to Staff',
      progressPercent: pct,
      currentCycleProgress: pct,
      cycleNumber: currentCycleNumber,
      isTerminal: false,
      totalCycles,
      disputedCycles,
      confirmations: null
    };
  }
  if (status === S.HOD_VERIFIED) {
    return { stage: 'HOD Departmentally Verified', progressPercent: 35, currentCycleProgress: 35, cycleNumber: 1, isTerminal: false, totalCycles, disputedCycles, confirmations: null };
  }
  if (status === S.ADMIN_VERIFIED) {
    return { stage: 'Admin Genuineness Verified', progressPercent: 20, currentCycleProgress: 20, cycleNumber: 1, isTerminal: false, totalCycles, disputedCycles, confirmations: null };
  }
  return { stage: 'Submitted', progressPercent: 10, currentCycleProgress: 10, cycleNumber: 1, isTerminal: false, totalCycles, disputedCycles, confirmations: null };
}

/**
 * Orchestrates Task 44 Complaint Lifecycle v2 (Admin triage -> HOD triage -> Staff investigation -> Dual Confirmation).
 * Gated by LIFECYCLE_V2_ENABLED (defaults to false while Migration 005 is unapplied).
 */
export class LifecycleOrchestratorService {
  constructor({ dbPool = pool, env = process.env } = {}) {
    this.dbPool = dbPool;
    this.env = env;
  }

  _requireFeatureEnabled() {
    if (!isLifecycleV2Enabled(this.env)) {
      throw new ApiError(
        503,
        'Enhanced verification and dual-confirmation lifecycle is disabled until Migration 005 is applied and LIFECYCLE_V2_ENABLED=true.'
      );
    }
  }

  async _withTransaction(fn) {
    this._requireFeatureEnabled();
    const conn = await this.dbPool.getConnection();
    await conn.beginTransaction();
    try {
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err) {
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async verifyAsAdmin(complaintId, payload, user, ipAddress = null) {
    const parsed = triageDecisionSchema.parse(payload);
    if (parsed.decision === 'reassigned') {
      throw ApiError.badRequest("Administrator triage supports only 'approved' or 'rejected'.");
    }

    return this._withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      const targetStatus = parsed.decision === 'approved' ? S.ADMIN_VERIFIED : S.REJECTED;

      const audit = LifecyclePolicyService.validateTransition({
        complaint,
        targetStatus,
        user,
        reason: parsed.remarks,
        expectedCurrentStatus: parsed.expectedStatus || S.SUBMITTED,
        requireReason: parsed.decision === 'rejected'
      });

      await conn.query(
        `UPDATE complaints
         SET status = ?, admin_verified_by = ?, admin_verified_at = CURRENT_TIMESTAMP, admin_verification_remarks = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetStatus, user.id, parsed.remarks || null, complaintId]
      );

      await VerificationHistoryService.recordTriageDecision(conn, {
        complaint,
        stage: 'admin_triage',
        decision: parsed.decision,
        authenticatedUser: user,
        remarks: parsed.remarks
      });

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, audit.previousStatus, audit.newStatus, user.id, parsed.remarks || `Admin ${parsed.decision}`]
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: `admin_triage_${parsed.decision}`,
        oldValues: { status: audit.previousStatus },
        newValues: { status: audit.newStatus },
        ipAddress
      });

      return { complaintId, status: targetStatus, decision: parsed.decision };
    });
  }

  async verifyAsHod(complaintId, payload, user, ipAddress = null) {
    const parsed = triageDecisionSchema.parse(payload);

    return this._withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      const targetStatus = parsed.decision === 'approved' ? S.HOD_VERIFIED : S.REJECTED;

      const isReopenedReview = complaint?.status === S.REOPENED;
      const audit = LifecyclePolicyService.validateTransition({
        complaint,
        targetStatus,
        user,
        reason: parsed.remarks,
        expectedCurrentStatus: parsed.expectedStatus || (isReopenedReview ? S.REOPENED : S.ADMIN_VERIFIED),
        requireReason: parsed.decision !== 'approved'
      });

      await conn.query(
        `UPDATE complaints
         SET status = ?, hod_verified_by = ?, hod_verified_at = CURRENT_TIMESTAMP, hod_verification_remarks = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [targetStatus, user.id, parsed.remarks || null, complaintId]
      );

      await VerificationHistoryService.recordTriageDecision(conn, {
        complaint,
        stage: 'hod_triage',
        decision: parsed.decision,
        authenticatedUser: user,
        remarks: parsed.remarks
      });

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, audit.previousStatus, audit.newStatus, user.id, parsed.remarks || `HOD ${parsed.decision}`]
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: `hod_triage_${parsed.decision}`,
        oldValues: { status: audit.previousStatus },
        newValues: { status: audit.newStatus },
        ipAddress
      });

      if (isReopenedReview && complaint.student_id && Number(complaint.student_id) !== Number(user.id)) {
        try {
          const codeLabel = complaint.complaint_code || `#${complaintId}`;
          await NotificationService.createNotification(
            {
              recipient_user_id: complaint.student_id,
              complaint_id: complaintId,
              notification_type: parsed.decision === 'approved' ? 'reopen_verified_by_hod' : 'reopen_rejected_by_hod',
              title: parsed.decision === 'approved'
                ? 'Reopened Issue Verified by HOD'
                : 'Reopened Issue Rejected by HOD',
              message: parsed.decision === 'approved'
                ? `HOD verified your reopened complaint (${codeLabel}) as genuine. It is proceeding to faculty assignment.`
                : `HOD reviewed your reopened complaint (${codeLabel}) and rejected it as not genuine.${parsed.remarks ? ` Remarks: "${parsed.remarks}"` : ''}`
            },
            conn
          );
        } catch {
          // Non-blocking notification dispatch
        }
      }

      return { complaintId, status: targetStatus, decision: parsed.decision };
    });
  }

  async assignComplaint(complaintId, payload, user, ipAddress = null) {
    const parsed = assignLifecycleSchema.parse(payload);

    return this._withTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];

      const audit = LifecyclePolicyService.validateTransition({
        complaint,
        targetStatus: S.ASSIGNED,
        user,
        reason: parsed.remarks,
        expectedCurrentStatus: parsed.expectedStatus || null
      });

      const [staffRows] = await conn.query(
        `SELECT u.id, u.department_id, r.role_name
         FROM users u JOIN roles r ON u.role_id = r.id
         WHERE u.id = ? AND u.is_active = TRUE LIMIT 1`,
        [parsed.assigned_to]
      );
      const staff = staffRows?.[0];
      if (!staff || !isFacultyRole(staff.role_name)) {
        throw ApiError.badRequest('Assigned user must be an active Staff member.');
      }
      if (complaint.department_id && staff.department_id && Number(staff.department_id) !== Number(complaint.department_id)) {
        throw ApiError.badRequest('Assigned Staff member must belong to the complaint department.');
      }

      await conn.query('UPDATE complaint_assignments SET unassigned_at = CURRENT_TIMESTAMP WHERE complaint_id = ? AND unassigned_at IS NULL', [complaintId]);
      await conn.query(
        'INSERT INTO complaint_assignments (complaint_id, assigned_to, assigned_by, department_id, assignment_notes) VALUES (?, ?, ?, ?, ?)',
        [complaintId, staff.id, user.id, complaint.department_id || staff.department_id, parsed.remarks || null]
      );
      await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [S.ASSIGNED, complaintId]);
      await conn.query(
        'INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks) VALUES (?, ?, ?, ?, ?)',
        [complaintId, audit.previousStatus, S.ASSIGNED, user.id, parsed.remarks || 'Assigned to Staff']
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'lifecycle_v2_assigned',
        oldValues: { status: audit.previousStatus },
        newValues: { status: S.ASSIGNED, assigned_to: staff.id },
        ipAddress
      });

      try {
        if (staff.id && Number(staff.id) !== Number(user.id)) {
          await NotificationService.createNotification(
            {
              recipient_user_id: staff.id,
              complaint_id: complaintId,
              notification_type: 'complaint_assigned',
              title: 'Complaint Assigned to You',
              message: `Complaint ${complaint.complaint_code || `#${complaintId}`} has been assigned to you by HOD.`
            },
            conn
          );
        }
        if (complaint.student_id && Number(complaint.student_id) !== Number(user.id)) {
          await NotificationService.createNotification(
            {
              recipient_user_id: complaint.student_id,
              complaint_id: complaintId,
              notification_type: 'complaint_assigned',
              title: 'Faculty Assigned to Your Complaint',
              message: `HOD has assigned a faculty member to resolve your complaint (${complaint.complaint_code || `#${complaintId}`}).`
            },
            conn
          );
        }
      } catch {
        // Non-blocking notification dispatch
      }

      return { complaintId, status: S.ASSIGNED, assigned_to: staff.id };
    });
  }

  async startInvestigation(complaintId, payload, user, ipAddress = null) {
    const remarks = String(payload?.remarks || '').trim();
    return this._withTransaction(async (conn) => {
      const [rows] = await conn.query(
        `SELECT c.*, ca.assigned_to AS current_assigned_to
         FROM complaints c
         LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
         WHERE c.id = ? FOR UPDATE`,
        [complaintId]
      );
      const complaint = rows?.[0];

      const audit = LifecyclePolicyService.validateTransition({
        complaint,
        targetStatus: S.IN_PROGRESS,
        user,
        reason: remarks
      });

      await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [S.IN_PROGRESS, complaintId]);
      await conn.query(
        'INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks) VALUES (?, ?, ?, ?, ?)',
        [complaintId, audit.previousStatus, S.IN_PROGRESS, user.id, remarks || 'Staff started investigation']
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'investigation_started',
        oldValues: { status: audit.previousStatus },
        newValues: { status: S.IN_PROGRESS },
        ipAddress
      });

      return { complaintId, status: S.IN_PROGRESS };
    });
  }

  async submitResolutionProposal(complaintId, payload, user, ipAddress = null, files = []) {
    const rawPayload = { ...(payload || {}) };
    if (typeof rawPayload.commitment_id === 'string') {
      if (rawPayload.commitment_id.trim() === '') {
        rawPayload.commitment_id = null;
      } else if (/^\d+$/.test(rawPayload.commitment_id.trim())) {
        rawPayload.commitment_id = Number(rawPayload.commitment_id.trim());
      }
    }

    let parsed;
    try {
      parsed = resolutionProposalSchema.parse(rawPayload);
    } catch (parseErr) {
      await removeUploadedFiles(files);
      throw parseErr;
    }

    const verifiedFiles = await validateAndFinalizeUploadedFiles(files, {
      targetDir: RESOLUTION_UPLOAD_DIR,
      relativePrefix: 'uploads/resolutions'
    });

    try {
      return await this._withTransaction(async (conn) => {
        const [rows] = await conn.query(
          `SELECT c.*, ca.assigned_to AS current_assigned_to
           FROM complaints c
           LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
           WHERE c.id = ? FOR UPDATE`,
          [complaintId]
        );
        const complaint = rows?.[0];

        const audit = LifecyclePolicyService.validateTransition({
          complaint,
          targetStatus: S.AWAITING_CONFIRMATION,
          user,
          reason: parsed.resolution_description
        });

        const [cycleRows] = await conn.query(
          'SELECT COALESCE(MAX(cycle_number), 0) AS max_cycle FROM resolutions WHERE complaint_id = ?',
          [complaintId]
        );
        const nextCycle = Number(cycleRows?.[0]?.max_cycle || 0) + 1;

        const [resInsert] = await conn.query(
          `INSERT INTO resolutions (complaint_id, cycle_number, commitment_id, submitted_by, resolution_description, status)
           VALUES (?, ?, ?, ?, ?, 'submitted')`,
          [complaintId, nextCycle, parsed.commitment_id || null, user.id, parsed.resolution_description]
        );
        const resolutionId = resInsert?.insertId || null;

        const insertedAttachments = [];
        for (const fileMeta of verifiedFiles) {
          const [attInsert] = await conn.query(
            `INSERT INTO attachments
              (complaint_id, resolution_id, uploaded_by, original_filename, stored_filename, mime_type, file_size, storage_path, uploaded_at)
             VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
            [
              resolutionId,
              user.id,
              fileMeta.original_filename,
              fileMeta.stored_filename,
              fileMeta.mime_type,
              fileMeta.file_size,
              fileMeta.storage_path
            ]
          );
          insertedAttachments.push({
            id: attInsert?.insertId || null,
            original_filename: fileMeta.original_filename,
            mime_type: fileMeta.mime_type,
            file_size: fileMeta.file_size,
            download_url: `/api/resolutions/${resolutionId}/attachments/${attInsert?.insertId || 0}`
          });
        }

        await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
          S.AWAITING_CONFIRMATION,
          complaintId
        ]);
        await conn.query(
          'INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks) VALUES (?, ?, ?, ?, ?)',
          [complaintId, audit.previousStatus, S.AWAITING_CONFIRMATION, user.id, `Proposed resolution (Cycle ${nextCycle})`]
        );

        await AuditService.logEvent(conn, {
          actorUserId: user.id,
          entityType: 'resolution',
          entityId: resolutionId || complaintId,
          action: 'resolution_proposed_v2',
          newValues: {
            complaint_id: complaintId,
            cycle_number: nextCycle,
            attachment_count: insertedAttachments.length
          },
          ipAddress
        });

        return {
          resolutionId,
          complaintId,
          cycleNumber: nextCycle,
          status: S.AWAITING_CONFIRMATION,
          attachments: insertedAttachments
        };
      });
    } catch (txErr) {
      await removeUploadedFiles(verifiedFiles.length ? verifiedFiles : files);
      throw txErr;
    }
  }

  async confirmOrDisputeResolution(resolutionId, payload, user, ipAddress = null) {
    const parsed = dualConfirmationSchema.parse(payload);

    return this._withTransaction(async (conn) => {
      const [resRows] = await conn.query('SELECT * FROM resolutions WHERE id = ? FOR UPDATE', [resolutionId]);
      const resolution = resRows?.[0];
      if (!resolution) {
        throw ApiError.notFound('Resolution not found.');
      }

      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [resolution.complaint_id]);
      const complaint = compRows?.[0];

      const [verifRows] = await conn.query(
        'SELECT id, resolution_id, verified_by, verifier_role, is_legacy, verification_status FROM resolution_verifications WHERE resolution_id = ?',
        [resolutionId]
      );

      const evaluation = LifecyclePolicyService.evaluateDualConfirmation({
        complaint,
        resolution,
        existingVerifications: verifRows || [],
        user,
        decision: parsed.decision,
        remarks: parsed.remarks
      });

      LifecyclePolicyService.assertActiveVerificationRecordIntegrity({
        is_legacy: false,
        verifier_role: user.role
      });

      try {
        await conn.query(
          `INSERT INTO resolution_verifications (resolution_id, verified_by, verifier_role, is_legacy, verification_status, remarks)
           VALUES (?, ?, ?, FALSE, ?, ?)`,
          [resolutionId, user.id, user.role, parsed.decision, parsed.remarks || null]
        );
      } catch (dbErr) {
        if (dbErr?.code === 'ER_DUP_ENTRY' || dbErr?.errno === 1062) {
          if (parsed.decision === 'disputed') {
            await conn.query(
              `UPDATE resolution_verifications
               SET verified_by = ?, verification_status = 'disputed', remarks = ?, verified_at = CURRENT_TIMESTAMP
               WHERE resolution_id = ? AND verifier_role = ? AND is_legacy = FALSE`,
              [user.id, parsed.remarks || null, resolutionId, user.role]
            );
          } else {
            throw ApiError.conflict(`${user.role} has already submitted a confirmation for this resolution cycle.`);
          }
        } else {
          throw dbErr;
        }
      }

      const simulatedNextVerifs = [
        ...(verifRows || []),
        { resolution_id: resolutionId, verifier_role: user.role, is_legacy: false, verification_status: parsed.decision }
      ];
      LifecyclePolicyService.assertLifecycleInvariants({
        complaint,
        resolution: { ...resolution, status: evaluation.resolutionStatus },
        verifications: simulatedNextVerifs,
        targetStatus: evaluation.complaintStatus
      });

      if (evaluation.resolutionStatus !== resolution.status) {
        await conn.query('UPDATE resolutions SET status = ? WHERE id = ?', [evaluation.resolutionStatus, resolutionId]);
      }

      if (evaluation.complaintStatus === S.CLOSED) {
        await conn.query(
          'UPDATE complaints SET status = ?, closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [S.CLOSED, complaint.id]
        );
      } else if (evaluation.complaintStatus === S.REOPENED) {
        await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
          S.REOPENED,
          complaint.id
        ]);
      }

      if (evaluation.complaintStatus !== complaint.status) {
        await conn.query(
          'INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks) VALUES (?, ?, ?, ?, ?)',
          [complaint.id, complaint.status, evaluation.complaintStatus, user.id, evaluation.auditEvent.reason]
        );
      }

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'resolution',
        entityId: resolutionId,
        action: `dual_confirmation_${parsed.decision}`,
        oldValues: { complaint_status: complaint.status, resolution_status: resolution.status },
        newValues: { complaint_status: evaluation.complaintStatus, resolution_status: evaluation.resolutionStatus, verifier_role: user.role },
        ipAddress
      });

      try {
        const codeLabel = complaint.complaint_code || `#${complaint.id}`;
        if (parsed.decision === 'accepted' && evaluation.complaintStatus === S.AWAITING_CONFIRMATION && complaint.department_id) {
          const [deptRows] = await conn.query('SELECT department_head_id FROM departments WHERE id = ?', [complaint.department_id]);
          const hodId = deptRows?.[0]?.department_head_id;
          if (hodId && Number(hodId) !== Number(user.id)) {
            await NotificationService.createNotification(
              {
                recipient_user_id: hodId,
                complaint_id: complaint.id,
                notification_type: 'resolution_confirmed_by_student',
                title: 'Student Confirmed Resolution — HOD Approval Needed',
                message: `The student confirmed that complaint (${codeLabel}) is solved. Please review and approve closure.`
              },
              conn
            );
          }
        } else if (evaluation.complaintStatus === S.REOPENED) {
          if (complaint.department_id) {
            const [deptRows] = await conn.query('SELECT department_head_id FROM departments WHERE id = ?', [complaint.department_id]);
            const hodId = deptRows?.[0]?.department_head_id;
            if (hodId && Number(hodId) !== Number(user.id)) {
              await NotificationService.createNotification(
                {
                  recipient_user_id: hodId,
                  complaint_id: complaint.id,
                  notification_type: 'complaint_reopened',
                  title: 'Reopened Issue — HOD Verification Required',
                  message: `Complaint (${codeLabel}) was reopened by ${user.role}. Please verify if genuine to continue assignment, or reject if not genuine.${parsed.remarks ? ` Reason: "${parsed.remarks}"` : ''}`
                },
                conn
              );
            }
          }
          if (resolution.submitted_by && Number(resolution.submitted_by) !== Number(user.id)) {
            await NotificationService.createNotification(
              {
                recipient_user_id: resolution.submitted_by,
                complaint_id: complaint.id,
                notification_type: 'complaint_reopened',
                title: 'Complaint Reopened by Student',
                message: `Complaint (${codeLabel}) was reopened and is pending HOD verification.${parsed.remarks ? ` Reason: "${parsed.remarks}"` : ''}`
              },
              conn
            );
          }
        } else if (evaluation.complaintStatus === S.CLOSED) {
          if (complaint.student_id && Number(complaint.student_id) !== Number(user.id)) {
            await NotificationService.createNotification(
              {
                recipient_user_id: complaint.student_id,
                complaint_id: complaint.id,
                notification_type: 'complaint_closed',
                title: 'Complaint Solved & Closed',
                message: `Both Student and HOD confirmed resolution for complaint (${codeLabel}). The complaint is now solved and closed.`
              },
              conn
            );
          }
          const [faRows] = await conn.query(
            `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id WHERE r.role_name = 'Faculty Admin' AND u.is_active = TRUE`
          );
          for (const fa of faRows || []) {
            if (Number(fa.id) !== Number(user.id)) {
              await NotificationService.createNotification(
                {
                  recipient_user_id: fa.id,
                  complaint_id: complaint.id,
                  notification_type: 'complaint_closed',
                  title: 'Complaint Solved & Closed',
                  message: `Complaint (${codeLabel}) was confirmed solved by Student and HOD and is now closed.`
                },
                conn
              );
            }
          }
        }
      } catch {
        // Non-blocking notification dispatch
      }

      return {
        resolutionId,
        complaintId: complaint.id,
        complaintStatus: evaluation.complaintStatus,
        resolutionStatus: evaluation.resolutionStatus,
        isFinallyResolved: evaluation.isFinallyResolved,
        awaitingRole: evaluation.awaitingRole || null
      };
    });
  }

  async getProgress(complaintId, user) {
    this._requireFeatureEnabled();
    const [compRows] = await this.dbPool.query(
      `SELECT c.*, ca.assigned_to AS current_assigned_to
       FROM complaints c
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE c.id = ? LIMIT 1`,
      [complaintId]
    );
    const complaint = compRows?.[0];
    if (!complaint) {
      throw ApiError.notFound('Complaint not found.');
    }

    LifecyclePolicyService.validateScope(complaint, user);

    const [resRows] = await this.dbPool.query(
      'SELECT id, cycle_number, status FROM resolutions WHERE complaint_id = ? ORDER BY cycle_number DESC',
      [complaintId]
    );
    const latestRes = resRows?.[0];
    let verifRows = [];
    if (latestRes) {
      const [rows] = await this.dbPool.query(
        'SELECT resolution_id, verifier_role, is_legacy, verification_status FROM resolution_verifications WHERE resolution_id = ?',
        [latestRes.id]
      );
      verifRows = rows || [];
    }

    return computeDeterministicLifecycleProgress({
      complaint,
      resolutions: resRows || [],
      activeVerifications: verifRows
    });
  }
}
