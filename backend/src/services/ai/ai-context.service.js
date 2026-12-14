import pool from '../../config/database.js';
import { ComplaintService } from '../complaint.service.js';
import { ApiError } from '../../utils/errors.js';

/**
 * Deterministic milestone calculator (never LLM-generated).
 */
export function computeComplaintMilestones(status, commitments = [], resolutions = []) {
  const s = String(status || '').toLowerCase();
  if (s === 'rejected') {
    return { stage: 'Rejected', progressPercent: 0, isTerminal: true };
  }
  if (s === 'closed' || s === 'resolved') {
    return { stage: 'Confirmed & Closed', progressPercent: 100, isTerminal: true };
  }
  if (s === 'awaiting_verification' || resolutions.length > 0) {
    return { stage: 'Resolution Submitted (Awaiting Confirmation)', progressPercent: 80, isTerminal: false };
  }
  if (s === 'reopened') {
    return { stage: 'Reopened (Under Re-investigation)', progressPercent: 50, isTerminal: false };
  }
  if (s === 'in_progress' || commitments.some((c) => c.status === 'active' || c.status === 'fulfilled')) {
    return { stage: 'Assigned & Investigation Active', progressPercent: 50, isTerminal: false };
  }
  if (s === 'assigned') {
    return { stage: 'Assigned to Faculty', progressPercent: 45, isTerminal: false };
  }
  if (s === 'management_pending' || s === 'management_clarification') {
    return { stage: 'Under Management Review', progressPercent: 35, isTerminal: false };
  }
  if (s === 'hod_verified' || s === 'management_approved' || s === 'management_rejected' || s === 'under_review') {
    return { stage: 'HOD Verified / Awaiting Assignment', progressPercent: 30, isTerminal: false };
  }
  if (s === 'admin_verified') {
    return { stage: 'Faculty Admin Verified (Pending HOD)', progressPercent: 20, isTerminal: false };
  }
  if (s === 'clarification_requested') {
    return { stage: 'Clarification Requested', progressPercent: 15, isTerminal: false };
  }
  return { stage: 'Submitted', progressPercent: 10, isTerminal: false };
}

/**
 * Role-Scoped Live Complaint Context Builder.
 * Reuses ComplaintService.getComplaintById authorization and strips all PII/internal paths.
 */
export class AiContextService {
  constructor(dbPool = pool) {
    this.dbPool = dbPool;
  }

  async resolveComplaintId(complaintIdOrCode) {
    if (typeof complaintIdOrCode === 'number' && Number.isInteger(complaintIdOrCode) && complaintIdOrCode > 0) {
      return complaintIdOrCode;
    }
    const raw = String(complaintIdOrCode || '').trim();
    if (/^\d+$/.test(raw)) {
      const id = Number(raw);
      if (id > 0) return id;
    }
    if (/^CLR-\d+$/i.test(raw)) {
      const [rows] = await this.dbPool.query(
        'SELECT id FROM complaints WHERE complaint_code = ? LIMIT 1',
        [raw.toUpperCase()]
      );
      if (!rows || rows.length === 0) {
        throw new ApiError(404, 'Complaint not found.');
      }
      return rows[0].id;
    }
    throw new ApiError(400, 'Invalid complaint identifier.');
  }

  async getAuthorizedComplaintContext(complaintIdOrCode, user) {
    if (!user || !user.id || !user.role) {
      throw new ApiError(401, 'Authentication required.');
    }

    const numericId = await this.resolveComplaintId(complaintIdOrCode);

    // Enforces Student ownership, Staff assignment, HOD department scope, and Admin global scope
    const complaint = await ComplaintService.getComplaintById(numericId, user, this.dbPool);

    const [commitments] = await this.dbPool.query(
      `SELECT required_action, expected_outcome, original_deadline, current_deadline, status
       FROM commitments
       WHERE complaint_id = ?
       ORDER BY created_at ASC`,
      [numericId]
    );

    const [resolutions] = await this.dbPool.query(
      `SELECT id, resolution_description, submitted_at
       FROM resolutions
       WHERE complaint_id = ?
       ORDER BY submitted_at DESC`,
      [numericId]
    );

    const [attachments] = await this.dbPool.query(
      `SELECT a.original_filename, a.mime_type, a.file_size, a.uploaded_at
       FROM attachments a
       LEFT JOIN resolutions r ON a.resolution_id = r.id
       WHERE a.complaint_id = ? OR r.complaint_id = ?
       ORDER BY a.uploaded_at ASC`,
      [numericId, numericId]
    );

    const milestones = computeComplaintMilestones(complaint.status, commitments || [], resolutions || []);

    // Strictly sanitized DTO: NO student_email, NO student_identifier, NO student_name, NO storage_path
    return {
      complaint_code: complaint.complaint_code,
      title: complaint.title,
      description: complaint.description,
      location: complaint.location,
      category_name: complaint.category_name,
      department_name: complaint.department_name || 'Unassigned',
      severity: complaint.severity,
      status: complaint.status,
      created_at: complaint.created_at,
      updated_at: complaint.updated_at,
      closed_at: complaint.closed_at || null,
      milestones,
      status_history: (complaint.status_history || []).map((h) => ({
        previous_status: h.previous_status,
        new_status: h.new_status,
        changed_by_role: h.changed_by_role,
        remarks: h.remarks,
        changed_at: h.changed_at
      })),
      commitments: (commitments || []).map((c) => ({
        required_action: c.required_action,
        expected_outcome: c.expected_outcome,
        original_deadline: c.original_deadline,
        current_deadline: c.current_deadline,
        status: c.status
      })),
      resolutions: (resolutions || []).map((r) => ({
        resolution_notes: r.resolution_description ?? r.resolution_notes ?? '',
        submitted_at: r.submitted_at
      })),
      attachments_metadata: (attachments || []).map((a) => ({
        original_filename: a.original_filename,
        mime_type: a.mime_type,
        file_size: a.file_size,
        uploaded_at: a.uploaded_at
      }))
    };
  }

  /**
   * Controlled, role-scoped read-only summary for chatbot live answers (never model-generated SQL).
   */
  async getRoleScopedLiveSummary(user) {
    if (!user || !user.id || !user.role) {
      throw new ApiError(401, 'Authentication required.');
    }

    const role = String(user.role).trim().toLowerCase();

    if (role === 'student') {
      const [complaints] = await this.dbPool.query(
        `SELECT complaint_code, title, status, severity, updated_at
         FROM complaints
         WHERE student_id = ? OR reporter_user_id = ?
         ORDER BY updated_at DESC
         LIMIT 10`,
        [user.id, user.id]
      );
      const [commitments] = await this.dbPool.query(
        `SELECT c.complaint_code, cm.required_action, cm.current_deadline, cm.status
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE (c.student_id = ? OR c.reporter_user_id = ?)
           AND (cm.status = 'overdue' OR (cm.status = 'active' AND cm.current_deadline < NOW()))
         ORDER BY cm.current_deadline ASC
         LIMIT 10`,
        [user.id, user.id]
      );
      return {
        scope: 'Student (own complaints only)',
        recent_complaints: complaints || [],
        overdue_commitments: commitments || []
      };
    }

    if (role === 'staff' || role === 'faculty') {
      const [assigned] = await this.dbPool.query(
        `SELECT c.complaint_code, c.title, c.status, c.severity, c.updated_at
         FROM complaint_assignments ca
         JOIN complaints c ON ca.complaint_id = c.id
         WHERE ca.assigned_to = ?
         ORDER BY c.updated_at DESC
         LIMIT 10`,
        [user.id]
      );
      const [commitments] = await this.dbPool.query(
        `SELECT c.complaint_code, cm.required_action, cm.current_deadline, cm.status,
                (cm.status = 'overdue' OR (cm.status = 'active' AND cm.current_deadline < NOW())) AS is_overdue
         FROM commitments cm
         JOIN complaints c ON cm.complaint_id = c.id
         WHERE cm.responsible_user_id = ? AND cm.status IN ('active', 'overdue')
         ORDER BY cm.current_deadline ASC
         LIMIT 15`,
        [user.id]
      );
      return {
        scope: 'Faculty (assigned complaints & commitments)',
        assigned_complaints: assigned || [],
        active_or_overdue_commitments: commitments || []
      };
    }

    if (role === 'faculty admin' || role === 'faculty_admin') {
      const [queue] = await this.dbPool.query(
        `SELECT complaint_code, title, status, severity, created_at
         FROM complaints
         WHERE status IN ('submitted', 'clarification_requested')
         ORDER BY created_at ASC
         LIMIT 15`
      );
      return {
        scope: 'Faculty Admin (verification queue; reporter PII excluded)',
        pending_verification_count: (queue || []).length,
        verification_queue: queue || []
      };
    }

    if (role === 'department head' || role === 'hod' || role === 'department_head') {
      const deptId = user.department_id || null;
      if (!deptId) {
        return { scope: 'HOD (no department assigned)', counts: {}, recent_complaints: [] };
      }
      const [counts] = await this.dbPool.query(
        `SELECT status, COUNT(*) AS count
         FROM complaints
         WHERE department_id = ?
         GROUP BY status`,
        [deptId]
      );
      const [escalations] = await this.dbPool.query(
        `SELECT c.complaint_code, e.escalation_level, e.reason, e.status, e.escalated_at
         FROM escalations e
         JOIN complaints c ON e.complaint_id = c.id
         WHERE c.department_id = ? AND e.status != 'resolved'
         ORDER BY e.escalated_at DESC
         LIMIT 10`,
        [deptId]
      );
      return {
        scope: `HOD (department_id=${deptId})`,
        department_status_counts: counts || [],
        open_escalations: escalations || []
      };
    }

    if (role === 'management') {
      const [forwarded] = await this.dbPool.query(
        `SELECT c.complaint_code, c.title, c.status, mr.decision, mr.request_reason, mr.created_at
         FROM management_requests mr
         JOIN complaints c ON mr.complaint_id = c.id
         ORDER BY mr.created_at DESC
         LIMIT 15`
      );
      return {
        scope: 'Management (HOD-forwarded requests only)',
        forwarded_requests: forwarded || []
      };
    }

    // System Admin / Administrator: institution-wide monitoring summary (no operational decision authority)
    const [[totals]] = await this.dbPool.query(
      `SELECT COUNT(*) AS total_complaints,
              SUM(status IN ('closed', 'resolved')) AS closed_complaints,
              SUM(status = 'reopened') AS reopened_complaints
       FROM complaints`
    );
    const [[pendingApprovals]] = await this.dbPool.query(
      `SELECT COUNT(*) AS pending_privileged_approvals
       FROM users
       WHERE approval_status = 'pending'`
    );
    const [[openEsc]] = await this.dbPool.query(
      `SELECT COUNT(*) AS open_escalations
       FROM escalations
       WHERE status != 'resolved'`
    );
    return {
      scope: 'System Admin (institution-wide read-only monitoring)',
      total_complaints: Number(totals?.total_complaints || 0),
      closed_complaints: Number(totals?.closed_complaints || 0),
      reopened_complaints: Number(totals?.reopened_complaints || 0),
      pending_privileged_approvals: Number(pendingApprovals?.pending_privileged_approvals || 0),
      open_escalations: Number(openEsc?.open_escalations || 0)
    };
  }
}
