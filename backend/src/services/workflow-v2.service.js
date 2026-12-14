import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { extractDeadlineFromStatusRemarks } from './ai/ai-deadline.service.js';
import {
  normalizeCanonicalRole,
  CANONICAL_ROLES,
  isFacultyAdminRole,
  isHodRole,
  isManagementRole,
  isFacultyRole
} from '../utils/roles.js';

export const facultyAdminVerifySchema = z
  .object({
    decision: z.enum(['genuine', 'not_genuine', 'clarification_requested']),
    remarks: z.string().trim().max(2000).optional().default(''),
    department_id: z.number().int().positive().optional().nullable(),
    priority_level: z.enum(['low', 'medium', 'high', 'urgent']).optional().nullable()
  })
  .strict();

export const clarificationResponseSchema = z
  .object({
    response: z.string().trim().min(5, 'Clarification response must be at least 5 characters.').max(2000)
  })
  .strict();

export const hodRoutingSchema = z
  .object({
    route: z.enum(['handle_locally', 'request_management', 'clarification_requested']),
    remarks: z.string().trim().max(2000).optional().default(''),
    support_details: z.string().trim().max(2000).optional().default('')
  })
  .strict();

export const managementDecisionSchema = z
  .object({
    decision: z.enum(['approved', 'rejected', 'clarification_requested']),
    decision_notes: z.string().trim().max(2000).optional().default(''),
    sanctioned_amount: z.number().nonnegative().optional().nullable(),
    sanctioned_resources: z.string().trim().max(1000).optional().nullable(),
    release_details: z.string().trim().max(1000).optional().nullable(),
    target_deadline: z.string().trim().optional().nullable()
  })
  .strict();

export const progressNoteSchema = z
  .object({
    note_text: z.string().trim().min(5, 'Progress note must be at least 5 characters.').max(2000)
  })
  .strict();

export const twoPartyConfirmSchema = z
  .object({
    decision: z.enum(['accepted', 'disputed']),
    remarks: z.string().trim().max(2000).optional().default(''),
    confirm_as: z.enum(['Reporter', 'Department Head']).optional()
  })
  .strict();

/**
 * Six-Role Persistent Complaint Workflow Service (Task 71).
 * Handles Faculty Admin verification, optional HOD->Management routing,
 * Management decisions, Faculty progress notes, two-party reporter+HOD closure,
 * and post-commit notifications.
 */
export class WorkflowV2Service {
  constructor({ dbPool = pool } = {}) {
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
      await conn.rollback();
      throw err;
    } finally {
      conn.release();
    }
  }

  async _safeNotify(payload) {
    try {
      const normalized = {
        ...payload,
        notification_type: payload.notification_type || payload.notificationType
      };
      delete normalized.notificationType;
      await NotificationService.createNotification(normalized, null, this.dbPool, { validateEntities: false });
      return { sent: true };
    } catch (err) {
      console.warn('[WorkflowV2 Notification Warning]', err?.message || 'Failed to persist notification');
      return { sent: false, error: err?.message || 'Notification persistence failed' };
    }
  }

  async _notifyRoleUsers(roleNames, { complaintId, notificationType, title, message, departmentId = null, extraUserIds = [] }) {
    try {
      const placeholders = roleNames.map(() => '?').join(', ');
      const params = [...roleNames];
      let deptFilter = '';
      if (departmentId) {
        deptFilter = ' AND u.department_id = ?';
        params.push(departmentId);
      }
      const [rows] = await this.dbPool.query(
        `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id
         WHERE r.role_name IN (${placeholders}) AND u.is_active = TRUE
           AND COALESCE(u.approval_status, 'approved') = 'approved'${deptFilter}`,
        params
      );
      const recipientIds = new Set((rows || []).map((r) => Number(r.id)).filter(Boolean));
      for (const uid of extraUserIds || []) {
        if (uid && Number(uid) > 0) recipientIds.add(Number(uid));
      }
      for (const recipientId of recipientIds) {
        await this._safeNotify({
          recipient_user_id: recipientId,
          complaint_id: complaintId,
          notification_type: notificationType,
          title,
          message
        });
      }
    } catch (err) {
      console.warn('[WorkflowV2 Role Notification Warning]', err?.message || 'Role notification failed');
    }
  }

  async facultyAdminVerify(complaintId, payload, user, ipAddress = null) {
    if (!isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only Faculty Admin can verify complaint genuineness and forward to HOD.');
    }
    const parsed = facultyAdminVerifySchema.parse(payload || {});
    if ((parsed.decision === 'not_genuine' || parsed.decision === 'clarification_requested') && parsed.remarks.length < 5) {
      throw ApiError.badRequest('Verification remarks (at least 5 characters) are required for rejection or clarification.');
    }

    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (complaint.status !== 'submitted' && complaint.status !== 'clarification_requested') {
        throw ApiError.conflict(`Complaint in status '${complaint.status}' cannot undergo Faculty Admin verification.`);
      }

      const targetDeptId = parsed.department_id || complaint.department_id;
      if (parsed.decision === 'genuine' && !targetDeptId) {
        throw ApiError.badRequest('Department is required to forward a verified complaint to HOD.');
      }

      let departmentHeadId = null;
      if (parsed.decision === 'genuine') {
        const [deptRows] = await conn.query(
          'SELECT id, department_name, is_active, department_head_id FROM departments WHERE id = ? LIMIT 1',
          [targetDeptId]
        );
        const dept = deptRows?.[0];
        if (!dept || dept.is_active === 0 || dept.is_active === false) {
          throw ApiError.badRequest('Selected department does not exist or is inactive.');
        }

        const [hodRows] = await conn.query(
          `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id
           WHERE u.is_active = 1
             AND COALESCE(u.approval_status, 'approved') = 'approved'
             AND r.role_name IN (?, ?) AND u.department_id = ?`,
          ['HOD', 'Department Head', targetDeptId]
        );
        const hasEligibleHod = (hodRows && hodRows.length > 0) || Boolean(dept.department_head_id);
        if (!hasEligibleHod) {
          throw ApiError.badRequest('No eligible active HOD is assigned to the selected department.');
        }
        departmentHeadId = dept.department_head_id || null;
      }

      const nextStatus =
        parsed.decision === 'genuine'
          ? 'admin_verified'
          : parsed.decision === 'not_genuine'
            ? 'rejected'
            : 'clarification_requested';

      const priorityConfig = {
        low: { severity: 'low', score: 25.0, level: 'low' },
        medium: { severity: 'medium', score: 50.0, level: 'medium' },
        high: { severity: 'high', score: 75.0, level: 'high' },
        urgent: { severity: 'critical', score: 95.0, level: 'urgent' }
      };
      const updatedPriority = parsed.priority_level ? priorityConfig[parsed.priority_level] : null;
      const priorityChanged =
        Boolean(updatedPriority) && updatedPriority.level !== String(complaint.priority_level || '').toLowerCase();

      await conn.query(
        `UPDATE complaints
         SET status = ?, department_id = COALESCE(?, department_id),
             ${updatedPriority ? 'severity = ?, priority_score = ?, priority_level = ?,' : ''}
             admin_verified_by = ?, admin_verified_at = CURRENT_TIMESTAMP,
             admin_verification_remarks = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        updatedPriority
          ? [
              nextStatus,
              targetDeptId,
              updatedPriority.severity,
              updatedPriority.score,
              updatedPriority.level,
              user.id,
              parsed.remarks || null,
              complaintId
            ]
          : [nextStatus, targetDeptId, user.id, parsed.remarks || null, complaintId]
      );

      const historyRemarkBase = parsed.remarks || `Faculty Admin: ${parsed.decision}`;
      const historyRemark = priorityChanged
        ? `${historyRemarkBase} [Priority updated to ${updatedPriority.level.toUpperCase()} by Faculty Admin]`
        : historyRemarkBase;

      try {
        await conn.query(
          `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
           VALUES (?, ?, ?, ?, ?)`,
          [complaintId, complaint.status, nextStatus, user.id, historyRemark]
        );
      } catch (histErr) {
        if (histErr?.errno === 1265 || histErr?.code === 'ER_WARN_DATA_TRUNCATED') {
          throw new ApiError(
            503,
            `Database lifecycle history ENUM does not yet support status '${nextStatus}'. Apply Migration 007 on the isolated database.`
          );
        }
        throw histErr;
      }

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: `faculty_admin_${parsed.decision}`,
        oldValues: { status: complaint.status, priority_level: complaint.priority_level },
        newValues: {
          status: nextStatus,
          department_id: targetDeptId,
          priority_level: updatedPriority ? updatedPriority.level : complaint.priority_level
        },
        ipAddress
      });

      return {
        complaintId,
        complaintCode: complaint.complaint_code,
        reporterUserId: complaint.reporter_user_id || complaint.student_id,
        departmentId: targetDeptId,
        departmentHeadId,
        previousStatus: complaint.status,
        status: nextStatus,
        decision: parsed.decision
      };
    });

    // Post-commit notifications
    if (txResult.decision === 'genuine') {
      await this._notifyRoleUsers(['HOD', 'Department Head'], {
        complaintId,
        departmentId: txResult.departmentId,
        extraUserIds: txResult.departmentHeadId ? [txResult.departmentHeadId] : [],
        notificationType: 'complaint_forwarded_to_hod',
        title: 'Verified Complaint Forwarded',
        message: `Complaint ${txResult.complaintCode || `#${complaintId}`} passed Faculty Admin verification and awaits HOD review.`
      });
    }
    await this._safeNotify({
      recipient_user_id: txResult.reporterUserId,
      complaint_id: complaintId,
      notification_type:
        txResult.decision === 'clarification_requested'
          ? 'clarification_requested'
          : 'complaint_status_updated',
      title:
        txResult.decision === 'clarification_requested'
          ? 'Clarification Requested'
          : 'Complaint Verification Update',
      message: `Your complaint (${txResult.complaintCode || `#${complaintId}`}) status is now ${txResult.status}.`
    });

    return txResult;
  }

  async respondToClarification(complaintId, payload, user, ipAddress = null) {
    const parsed = clarificationResponseSchema.parse(payload || {});
    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      const reporterId = complaint.reporter_user_id || complaint.student_id;
      if (reporterId !== user.id) {
        throw ApiError.forbidden('Only the original reporter can respond to a clarification request.');
      }
      if (complaint.status !== 'clarification_requested') {
        throw ApiError.conflict('Complaint is not awaiting clarification.');
      }

      await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
        'submitted',
        complaintId
      ]);
      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, complaint.status, 'submitted', user.id, `Clarification provided: ${parsed.response}`]
      );
      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: 'clarification_responded',
        oldValues: { status: complaint.status },
        newValues: { status: 'submitted' },
        ipAddress
      });

      return { complaintId, complaintCode: complaint.complaint_code, status: 'submitted' };
    });

    await this._notifyRoleUsers(['Faculty Admin'], {
      complaintId,
      notificationType: 'clarification_received',
      title: 'Clarification Submitted',
      message: `Reporter responded to clarification for complaint ${txResult.complaintCode || `#${complaintId}`}.`
    });
    return txResult;
  }

  async hodRoutingDecision(complaintId, payload, user, ipAddress = null) {
    if (!isHodRole(user?.role)) {
      throw ApiError.forbidden('Only HOD can perform departmental verification and routing.');
    }
    const parsed = hodRoutingSchema.parse(payload || {});
    if (parsed.route === 'request_management' && (parsed.remarks.length < 5 || parsed.support_details.length < 5)) {
      throw ApiError.badRequest('Reason and support details (min 5 chars each) are required when forwarding to Management.');
    }
    if (parsed.route === 'clarification_requested' && parsed.remarks.length < 5) {
      throw ApiError.badRequest('Clarification reason (min 5 chars) is required.');
    }

    const txResult = await this._withTx(async (conn) => {
      const [rows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = rows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (!user.department_id || complaint.department_id !== user.department_id) {
        throw ApiError.forbidden('Access denied: complaint belongs to another department.');
      }
      if (complaint.status !== 'admin_verified' && complaint.status !== 'management_rejected') {
        throw ApiError.conflict(`Complaint in status '${complaint.status}' cannot undergo HOD routing.`);
      }

      const nextStatus =
        parsed.route === 'handle_locally'
          ? 'hod_verified'
          : parsed.route === 'request_management'
            ? 'management_pending'
            : 'clarification_requested';

      await conn.query(
        `UPDATE complaints
         SET status = ?, hod_verified_by = ?, hod_verified_at = CURRENT_TIMESTAMP,
             hod_verification_remarks = ?, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [nextStatus, user.id, parsed.remarks || null, complaintId]
      );

      let managementRequestId = null;
      if (parsed.route === 'request_management') {
        const [ins] = await conn.query(
          `INSERT INTO management_requests (complaint_id, requested_by, request_reason, support_details, decision)
           VALUES (?, ?, ?, ?, 'pending')`,
          [complaintId, user.id, parsed.remarks, parsed.support_details]
        );
        managementRequestId = ins.insertId;
      }

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, complaint.status, nextStatus, user.id, parsed.remarks || `HOD route: ${parsed.route}`]
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint',
        entityId: complaintId,
        action: `hod_route_${parsed.route}`,
        oldValues: { status: complaint.status },
        newValues: { status: nextStatus, management_request_id: managementRequestId },
        ipAddress
      });

      return {
        complaintId,
        complaintCode: complaint.complaint_code,
        reporterUserId: complaint.reporter_user_id || complaint.student_id,
        route: parsed.route,
        status: nextStatus,
        managementRequestId
      };
    });

    // ROUTE B ONLY: Notify Management ONLY when HOD explicitly forwards to Management
    if (txResult.route === 'request_management') {
      await this._notifyRoleUsers(['Management'], {
        complaintId,
        notificationType: 'management_support_requested',
        title: 'HOD Requested Management Support',
        message: `HOD forwarded complaint ${txResult.complaintCode || `#${complaintId}`} for Management support.`
      });
    } else if (txResult.route === 'clarification_requested') {
      await this._safeNotify({
        recipient_user_id: txResult.reporterUserId,
        complaint_id: complaintId,
        notification_type: 'clarification_requested',
        title: 'Clarification Requested',
        message: `HOD requested clarification on complaint ${txResult.complaintCode || `#${complaintId}`}.`
      });
    }

    return txResult;
  }

  async listManagementRequests(user) {
    if (!isManagementRole(user?.role)) {
      throw ApiError.forbidden('Only Management users can view Management support requests.');
    }
    const [rows] = await this.dbPool.query(
      `SELECT mr.*, c.complaint_code, c.title, c.description, c.priority_level, c.status AS complaint_status,
              c.department_id, c.is_confidential, d.department_name, u.full_name AS requested_by_name,
              (SELECT cm.current_deadline
               FROM commitments cm
               WHERE cm.complaint_id = c.id
               ORDER BY cm.id DESC
               LIMIT 1) AS commitment_deadline,
              (SELECT cm.original_deadline
               FROM commitments cm
               WHERE cm.complaint_id = c.id
               ORDER BY cm.id DESC
               LIMIT 1) AS commitment_original_deadline,
              (SELECT r_cm.role_name
               FROM commitments cm
               JOIN users u_cm ON cm.created_by = u_cm.id
               JOIN roles r_cm ON u_cm.role_id = r_cm.id
               WHERE cm.complaint_id = c.id
               ORDER BY cm.id DESC
               LIMIT 1) AS commitment_assigned_by_role,
              (SELECT u_cm.full_name
               FROM commitments cm
               JOIN users u_cm ON cm.created_by = u_cm.id
               WHERE cm.complaint_id = c.id
               ORDER BY cm.id DESC
               LIMIT 1) AS commitment_assigned_by_name,
              (SELECT sh.remarks
               FROM complaint_status_history sh
               WHERE sh.complaint_id = c.id AND sh.previous_status IS NULL
               ORDER BY sh.id ASC
               LIMIT 1) AS initial_submission_remarks
       FROM management_requests mr
       JOIN complaints c ON mr.complaint_id = c.id
       LEFT JOIN departments d ON c.department_id = d.id
       LEFT JOIN users u ON mr.requested_by = u.id
       ORDER BY mr.created_at DESC`
    );
    return (rows || []).map((r) => {
      const { initial_submission_remarks, ...rest } = r;
      const extracted = extractDeadlineFromStatusRemarks(initial_submission_remarks);
      let aiDeadlineIso = null;
      if (extracted) {
        const parsed = new Date(extracted.includes(' ') && !extracted.includes('T') ? `${extracted.replace(' ', 'T')}Z` : extracted);
        if (!Number.isNaN(parsed.getTime())) {
          aiDeadlineIso = parsed.toISOString();
        }
      }
      const commitmentDeadline = rest.commitment_deadline || null;
      const hodDeadline =
        commitmentDeadline && String(rest.commitment_assigned_by_role || '').toLowerCase().includes('hod')
          ? commitmentDeadline
          : commitmentDeadline;
      return {
        ...rest,
        ai_deadline: aiDeadlineIso,
        student_deadline: aiDeadlineIso,
        hod_deadline: hodDeadline,
        commitment_deadline: commitmentDeadline,
        deadline: commitmentDeadline || aiDeadlineIso || null,
        is_confidential: Boolean(r.is_confidential),
        reporter_identity_masked: Boolean(r.is_confidential)
      };
    });
  }

  async decideManagementRequest(requestId, payload, user, ipAddress = null) {
    if (!isManagementRole(user?.role)) {
      throw ApiError.forbidden('Only Management users can decide Management support requests.');
    }
    const parsed = managementDecisionSchema.parse(payload || {});
    if ((parsed.decision === 'rejected' || parsed.decision === 'clarification_requested') && parsed.decision_notes.length < 5) {
      throw ApiError.badRequest('Mandatory explanation (at least 5 characters) is required for rejection or clarification.');
    }

    const txResult = await this._withTx(async (conn) => {
      const [reqRows] = await conn.query('SELECT * FROM management_requests WHERE id = ? FOR UPDATE', [requestId]);
      const mgmtReq = reqRows?.[0];
      if (!mgmtReq) throw ApiError.notFound('Management request not found.');
      if (mgmtReq.decision !== 'pending') {
        throw ApiError.conflict(`Management request is already '${mgmtReq.decision}'.`);
      }

      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [mgmtReq.complaint_id]);
      const complaint = compRows?.[0];
      if (!complaint) throw ApiError.notFound('Associated complaint not found.');

      const nextStatus =
        parsed.decision === 'approved'
          ? 'management_approved'
          : parsed.decision === 'rejected'
            ? 'management_rejected'
            : 'management_clarification';

      await conn.query(
        `UPDATE management_requests
         SET decision = ?, decision_by = ?, decision_notes = ?,
             sanctioned_amount = ?, sanctioned_resources = ?, release_details = ?,
             decided_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [
          parsed.decision,
          user.id,
          parsed.decision_notes || null,
          parsed.sanctioned_amount ?? null,
          parsed.sanctioned_resources ?? null,
          parsed.release_details ?? null,
          requestId
        ]
      );

      // Management never closes or resolves a complaint; control returns to HOD
      await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
        nextStatus,
        complaint.id
      ]);

      let commitmentDeadlineIso = null;
      if (parsed.decision === 'approved' && parsed.target_deadline) {
        const parsedDate = new Date(parsed.target_deadline);
        if (!Number.isNaN(parsedDate.getTime()) && parsedDate.getTime() > Date.now() && complaint.department_id) {
          const mysqlDeadline = parsedDate.toISOString().slice(0, 19).replace('T', ' ');
          const responsibleUserId = complaint.current_assigned_to || mgmtReq.requested_by;
          if (responsibleUserId) {
            await conn.query(
              `INSERT INTO commitments
               (complaint_id, responsible_user_id, responsible_department_id, required_action, expected_outcome, original_deadline, current_deadline, status, created_by)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
              [
                complaint.id,
                responsibleUserId,
                complaint.department_id,
                parsed.sanctioned_resources ? `Execute Management-approved work (${parsed.sanctioned_resources})` : 'Complete Management-approved complaint action',
                parsed.decision_notes || 'Work completed within Management target deadline',
                mysqlDeadline,
                mysqlDeadline,
                user.id
              ]
            );
            commitmentDeadlineIso = parsedDate.toISOString();
          }
        }
      }

      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaint.id, complaint.status, nextStatus, user.id, parsed.decision_notes || `Management ${parsed.decision}`]
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'management_request',
        entityId: requestId,
        action: `management_${parsed.decision}`,
        oldValues: { decision: 'pending', complaint_status: complaint.status },
        newValues: { decision: parsed.decision, complaint_status: nextStatus },
        ipAddress
      });

      return {
        requestId,
        complaintId: complaint.id,
        complaintCode: complaint.complaint_code,
        departmentId: complaint.department_id,
        requestedBy: mgmtReq.requested_by,
        reporterUserId: complaint.reporter_user_id || complaint.student_id,
        decision: parsed.decision,
        complaintStatus: nextStatus,
        targetDeadline: commitmentDeadlineIso
      };
    });

    const decisionTitle =
      txResult.decision === 'approved'
        ? 'Management Approved Request'
        : txResult.decision === 'clarification_requested'
          ? 'Management Requested Clarification'
          : 'Management Rejected Request';
    const deadlineMsg = txResult.targetDeadline
      ? ` Target deadline extended/set to ${new Date(txResult.targetDeadline).toLocaleDateString('en-GB')}. Please review and update/extend the student-visible commitment deadline if needed.`
      : '';
    const decisionMsg = `Management recorded '${txResult.decision}' for complaint ${txResult.complaintCode || `#${txResult.complaintId}`}.${deadlineMsg} Control returned to HOD.`;

    await this._notifyRoleUsers(['HOD', 'Department Head'], {
      complaintId: txResult.complaintId,
      departmentId: txResult.departmentId,
      extraUserIds: txResult.requestedBy ? [txResult.requestedBy] : [],
      notificationType: 'management_decision_received',
      title: decisionTitle,
      message: decisionMsg
    });

    await this._notifyRoleUsers(['Faculty Admin'], {
      complaintId: txResult.complaintId,
      notificationType: 'management_decision_received',
      title: decisionTitle,
      message: decisionMsg
    });

    if (txResult.reporterUserId && txResult.reporterUserId !== txResult.requestedBy) {
      await this._safeNotify({
        recipient_user_id: txResult.reporterUserId,
        complaint_id: txResult.complaintId,
        notification_type: 'complaint_status_updated',
        title: decisionTitle,
        message:
          txResult.decision === 'approved'
            ? `Management approved the request for your complaint (${txResult.complaintCode || `#${txResult.complaintId}`}). It has been returned to HOD for faculty assignment.${deadlineMsg}`
            : `Your complaint (${txResult.complaintCode || `#${txResult.complaintId}`}) status is now ${txResult.complaintStatus}.${deadlineMsg}`
      });
    }

    return txResult;
  }

  async resubmitToManagement(complaintId, payload, user, ipAddress = null) {
    if (!isHodRole(user?.role)) {
      throw ApiError.forbidden('Only HOD can respond to Management clarification.');
    }
    const parsed = clarificationResponseSchema.parse(payload || {});
    const txResult = await this._withTx(async (conn) => {
      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = compRows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');
      if (!user.department_id || complaint.department_id !== user.department_id) {
        throw ApiError.forbidden('Complaint belongs to another department.');
      }
      if (complaint.status !== 'management_clarification') {
        throw ApiError.conflict('Complaint is not awaiting Management clarification.');
      }

      const [reqRows] = await conn.query(
        'SELECT * FROM management_requests WHERE complaint_id = ? ORDER BY id DESC LIMIT 1 FOR UPDATE',
        [complaintId]
      );
      const latestReq = reqRows?.[0];
      if (!latestReq) throw ApiError.notFound('Management request not found.');

      await conn.query(
        `INSERT INTO management_requests (complaint_id, requested_by, request_reason, support_details, hod_clarification_response, decision)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
        [complaintId, user.id, latestReq.request_reason, latestReq.support_details, parsed.response]
      );
      await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
        'management_pending',
        complaintId
      ]);
      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [complaintId, complaint.status, 'management_pending', user.id, `HOD clarification response: ${parsed.response}`]
      );

      return { complaintId, complaintCode: complaint.complaint_code, status: 'management_pending' };
    });

    await this._notifyRoleUsers(['Management'], {
      complaintId,
      notificationType: 'management_support_requested',
      title: 'HOD Resubmitted Management Request',
      message: `HOD responded to Management clarification for complaint ${txResult.complaintCode || `#${complaintId}`}.`
    });
    return txResult;
  }

  async addProgressNote(complaintId, payload, user, ipAddress = null) {
    if (!isFacultyRole(user?.role)) {
      throw ApiError.forbidden('Only assigned Faculty can record investigation progress notes.');
    }
    const parsed = progressNoteSchema.parse(payload || {});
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
      if (complaint.current_assigned_to !== user.id) {
        throw ApiError.forbidden('Only the currently assigned Faculty member can add progress notes.');
      }
      if (complaint.status !== 'in_progress' && complaint.status !== 'assigned') {
        throw ApiError.conflict(`Cannot add investigation note when complaint is '${complaint.status}'.`);
      }

      const [ins] = await conn.query(
        `INSERT INTO complaint_progress_notes (complaint_id, author_user_id, author_role, note_text)
         VALUES (?, ?, ?, ?)`,
        [complaintId, user.id, normalizeCanonicalRole(user.role) || 'Faculty', parsed.note_text]
      );

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'complaint_progress_note',
        entityId: ins.insertId,
        action: 'progress_note_added',
        newValues: { complaint_id: complaintId },
        ipAddress
      });

      return {
        id: ins.insertId,
        complaintId,
        note_text: parsed.note_text,
        author_user_id: user.id,
        created_at: new Date().toISOString()
      };
    });

    return txResult;
  }

  async confirmAsTwoParties(resolutionId, payload, user, ipAddress = null) {
    const parsed = twoPartyConfirmSchema.parse(payload || {});
    if (parsed.decision === 'disputed' && parsed.remarks.length < 10) {
      throw ApiError.badRequest('Dispute remarks must be at least 10 characters.');
    }

    const txResult = await this._withTx(async (conn) => {
      const [resRows] = await conn.query('SELECT * FROM resolutions WHERE id = ? FOR UPDATE', [resolutionId]);
      const resolution = resRows?.[0];
      if (!resolution) throw ApiError.notFound('Resolution not found.');

      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [resolution.complaint_id]);
      const complaint = compRows?.[0];
      if (!complaint || complaint.status !== 'awaiting_verification') {
        throw ApiError.conflict('Complaint is not awaiting confirmation.');
      }

      const reporterId = complaint.reporter_user_id || complaint.student_id;
      const isReporter = reporterId === user.id;
      const isDeptHod = isHodRole(user.role) && user.department_id && complaint.department_id === user.department_id;

      if (!isReporter && !isDeptHod) {
        throw ApiError.forbidden('Only the original reporter or department HOD can confirm this resolution.');
      }

      // If the original reporter IS the HOD, allow explicit confirm_as='Reporter' vs 'Department Head'
      let verifierRole = isReporter ? 'Reporter' : 'Department Head';
      if (isReporter && isDeptHod) {
        if (parsed.confirm_as) {
          verifierRole = parsed.confirm_as;
        } else {
          const [existingRoles] = await conn.query(
            'SELECT verifier_role FROM resolution_verifications WHERE resolution_id = ? AND is_legacy = FALSE',
            [resolutionId]
          );
          const alreadyReporter = (existingRoles || []).some((v) => v.verifier_role === 'Reporter');
          verifierRole = alreadyReporter ? 'Department Head' : 'Reporter';
        }
      }

      const [verifRows] = await conn.query(
        'SELECT * FROM resolution_verifications WHERE resolution_id = ? AND is_legacy = FALSE',
        [resolutionId]
      );
      if ((verifRows || []).some((v) => v.verifier_role === verifierRole)) {
        throw ApiError.conflict(`${verifierRole} has already submitted a confirmation for this resolution cycle.`);
      }

      await conn.query(
        `INSERT INTO resolution_verifications (resolution_id, verified_by, verifier_role, is_legacy, verification_status, remarks)
         VALUES (?, ?, ?, FALSE, ?, ?)`,
        [resolutionId, user.id, verifierRole, parsed.decision, parsed.remarks || null]
      );

      if (parsed.decision === 'disputed') {
        await conn.query('UPDATE resolutions SET status = ? WHERE id = ?', ['disputed', resolutionId]);
        await conn.query('UPDATE complaints SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
          'reopened',
          complaint.id
        ]);
        await conn.query(
          `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
           VALUES (?, ?, ?, ?, ?)`,
          [complaint.id, complaint.status, 'reopened', user.id, `Disputed by ${verifierRole}: ${parsed.remarks}`]
        );
        return {
          resolutionId,
          complaintId: complaint.id,
          complaintCode: complaint.complaint_code,
          departmentId: complaint.department_id,
          reporterUserId: reporterId,
          complaintStatus: 'reopened',
          resolutionStatus: 'disputed',
          isFinallyResolved: false,
          awaitingRole: null
        };
      }

      const nextVerifs = [...(verifRows || []), { verifier_role: verifierRole, verification_status: 'accepted' }];
      const reporterAccepted = nextVerifs.some(
        (v) => (v.verifier_role === 'Reporter' || v.verifier_role === 'Student') && v.verification_status === 'accepted'
      );
      const hodAccepted = nextVerifs.some(
        (v) => (v.verifier_role === 'Department Head' || v.verifier_role === 'HOD') && v.verification_status === 'accepted'
      );

      if (reporterAccepted && hodAccepted) {
        await conn.query('UPDATE resolutions SET status = ? WHERE id = ?', ['accepted', resolutionId]);
        await conn.query(
          'UPDATE complaints SET status = ?, closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          ['closed', complaint.id]
        );
        await conn.query(
          `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
           VALUES (?, ?, ?, ?, ?)`,
          [complaint.id, complaint.status, 'closed', user.id, 'Both reporter and HOD confirmed resolution']
        );
        return {
          resolutionId,
          complaintId: complaint.id,
          complaintCode: complaint.complaint_code,
          departmentId: complaint.department_id,
          reporterUserId: reporterId,
          complaintStatus: 'closed',
          resolutionStatus: 'accepted',
          isFinallyResolved: true,
          awaitingRole: null
        };
      }

      return {
        resolutionId,
        complaintId: complaint.id,
        complaintCode: complaint.complaint_code,
        departmentId: complaint.department_id,
        reporterUserId: reporterId,
        complaintStatus: 'awaiting_verification',
        resolutionStatus: 'submitted',
        isFinallyResolved: false,
        awaitingRole: reporterAccepted ? 'HOD' : 'Reporter'
      };
    });

    await this._safeNotify({
      recipient_user_id: txResult.reporterUserId,
      complaint_id: txResult.complaintId,
      notification_type: txResult.isFinallyResolved ? 'complaint_closed' : 'resolution_confirmation_update',
      title: txResult.isFinallyResolved ? 'Complaint Closed' : 'Resolution Confirmation Update',
      message: `Complaint ${txResult.complaintCode || `#${txResult.complaintId}`} is now ${txResult.complaintStatus}.`
    });
    return txResult;
  }

  async getFullTimeline(complaintId, user) {
    const [compRows] = await this.dbPool.query(
      `SELECT c.*, ca.assigned_to AS current_assigned_to
       FROM complaints c
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE c.id = ? LIMIT 1`,
      [complaintId]
    );
    const complaint = compRows?.[0];
    if (!complaint) throw ApiError.notFound('Complaint not found.');

    const role = normalizeCanonicalRole(user?.role);
    const reporterId = complaint.reporter_user_id || complaint.student_id;
    if (role === CANONICAL_ROLES.STUDENT && reporterId !== user.id) throw ApiError.notFound('Complaint not found.');
    if (role === CANONICAL_ROLES.FACULTY && complaint.current_assigned_to !== user.id && reporterId !== user.id) {
      throw ApiError.notFound('Complaint not found.');
    }
    if (role === CANONICAL_ROLES.HOD && complaint.department_id !== user.department_id && reporterId !== user.id) {
      throw ApiError.notFound('Complaint not found.');
    }

    const [statusHistory] = await this.dbPool.query(
      'SELECT * FROM complaint_status_history WHERE complaint_id = ? ORDER BY changed_at ASC',
      [complaintId]
    );
    const [managementRequests] = await this.dbPool.query(
      'SELECT * FROM management_requests WHERE complaint_id = ? ORDER BY created_at ASC',
      [complaintId]
    );
    if (role === CANONICAL_ROLES.MANAGEMENT && (!managementRequests || managementRequests.length === 0)) {
      throw ApiError.notFound('Complaint was not forwarded to Management.');
    }
    const [progressNotes] = await this.dbPool.query(
      'SELECT * FROM complaint_progress_notes WHERE complaint_id = ? ORDER BY created_at ASC',
      [complaintId]
    );
    const [resolutions] = await this.dbPool.query(
      'SELECT * FROM resolutions WHERE complaint_id = ? ORDER BY cycle_number ASC',
      [complaintId]
    );

    return {
      complaintId,
      status: complaint.status,
      priority_level: complaint.priority_level,
      statusHistory: statusHistory || [],
      managementRequests: managementRequests || [],
      progressNotes: progressNotes || [],
      resolutions: resolutions || []
    };
  }
}
