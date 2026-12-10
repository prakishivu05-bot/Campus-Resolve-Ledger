import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import {
  CANONICAL_ROLES,
  normalizeCanonicalRole
} from '../utils/roles.js';

const CANONICAL_STAGES = [
  { key: 'submitted', label: 'Complaint Submitted', ownerRole: 'Student / Reporter' },
  { key: 'faculty_admin_verification', label: 'Faculty Admin Verification', ownerRole: 'Faculty Admin' },
  { key: 'hod_verification', label: 'HOD Verification', ownerRole: 'HOD' },
  { key: 'management_review', label: 'Management Review', ownerRole: 'Management', optional: true },
  { key: 'assigned', label: 'Faculty Assignment', ownerRole: 'HOD' },
  { key: 'in_progress', label: 'Investigation & Work', ownerRole: 'Faculty' },
  { key: 'awaiting_verification', label: 'Resolution Submitted', ownerRole: 'Faculty' },
  { key: 'student_confirmation', label: 'Student Confirmation', ownerRole: 'Student / Reporter' },
  { key: 'hod_confirmation', label: 'HOD Confirmation', ownerRole: 'HOD' },
  { key: 'reopened', label: 'Reopening', ownerRole: 'Faculty Admin / HOD', optional: true },
  { key: 'reverification', label: 'Reverification', ownerRole: 'Faculty / Faculty Admin', optional: true },
  { key: 'final_closure', label: 'Final Closure', ownerRole: 'Completed' }
];

function mapStatusToStageKey(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'submitted' || s === 'clarification_requested') return 'submitted';
  if (s === 'admin_verified') return 'hod_verification';
  if (s === 'management_pending' || s === 'management_clarification' || s === 'management_rejected') return 'management_review';
  if (s === 'management_approved' || s === 'hod_verified') return 'assigned';
  if (s === 'assigned') return 'in_progress';
  if (s === 'in_progress') return 'in_progress';
  if (s === 'awaiting_verification') return 'student_confirmation';
  if (s === 'reopened') return 'reopened';
  if (s === 'resolved' || s === 'closed') return 'final_closure';
  if (s === 'rejected') return 'final_closure';
  return 'submitted';
}

function getWhoNeedsToAct(status, complaint) {
  const s = String(status || '').toLowerCase();
  if (s === 'submitted') return 'Faculty Admin (verify genuineness)';
  if (s === 'clarification_requested') return 'Original Reporter (respond to clarification)';
  if (s === 'admin_verified') return 'HOD (review & route or assign)';
  if (s === 'management_pending') return 'Management (review support request)';
  if (s === 'management_clarification') return 'HOD (respond to Management clarification)';
  if (s === 'management_approved' || s === 'management_rejected' || s === 'hod_verified') {
    return 'HOD (assign eligible department Faculty)';
  }
  if (s === 'assigned' || s === 'in_progress') {
    return complaint?.current_assigned_staff_name
      ? `Faculty: ${complaint.current_assigned_staff_name}`
      : 'Assigned Faculty';
  }
  if (s === 'awaiting_verification') return 'Original Reporter & HOD (two-party confirmation)';
  if (s === 'reopened') return 'Faculty / Faculty Admin (reverification inspection & decision)';
  if (s === 'resolved' || s === 'closed') return 'No pending action (Closed)';
  if (s === 'rejected') return 'No pending action (Rejected)';
  return 'Workflow Reviewer';
}

export class JourneyTrackerService {
  static async recordTransition(
    conn,
    {
      complaintId,
      previousStatus = null,
      newStatus,
      previousOwnerId = null,
      newOwnerId = null,
      performedBy = null,
      reason = null,
      evidenceRef = null,
      reopeningCycleNumber = 0,
      stageKey = null
    }
  ) {
    try {
      await conn.query(
        `INSERT INTO complaint_journey_events
          (complaint_id, previous_status, new_status, previous_owner_id, new_owner_id, performed_by, reason, evidence_ref, reopening_cycle_number, stage_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          complaintId,
          previousStatus,
          newStatus,
          previousOwnerId,
          newOwnerId,
          performedBy,
          reason,
          evidenceRef,
          reopeningCycleNumber,
          stageKey || mapStatusToStageKey(newStatus)
        ]
      );
    } catch (err) {
      // Gracefully skip if Migration 008 has not been executed yet
      if (err?.code === 'ER_NO_SUCH_TABLE' || err?.errno === 1146) {
        return;
      }
      throw err;
    }
  }

  static async getComplaintJourney(complaintId, user, dbPool = pool) {
    const [compRows] = await dbPool.query(
      `SELECT c.*, ca.assigned_to AS current_assigned_to, staff.full_name AS current_assigned_staff_name,
              d.department_name
       FROM complaints c
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       LEFT JOIN users staff ON ca.assigned_to = staff.id
       LEFT JOIN departments d ON c.department_id = d.id
       WHERE c.id = ? LIMIT 1`,
      [complaintId]
    );
    const complaint = compRows?.[0];
    if (!complaint) throw ApiError.notFound('Complaint not found.');

    // Enforce strict role visibility
    const role = normalizeCanonicalRole(user?.role);
    const reporterId = Number(complaint.reporter_user_id || complaint.student_id);
    if (role === CANONICAL_ROLES.STUDENT && reporterId !== Number(user.id)) {
      throw ApiError.notFound('Complaint not found.');
    }
    if (role === CANONICAL_ROLES.FACULTY && Number(complaint.current_assigned_to) !== Number(user.id) && reporterId !== Number(user.id)) {
      throw ApiError.notFound('Complaint not found.');
    }
    if (role === CANONICAL_ROLES.HOD && Number(complaint.department_id) !== Number(user.department_id) && reporterId !== Number(user.id)) {
      throw ApiError.notFound('Complaint not found.');
    }

    const [historyRows] = await dbPool.query(
      `SELECT sh.*, u.full_name AS performed_by_name, r.role_name AS performed_by_role
       FROM complaint_status_history sh
       LEFT JOIN users u ON sh.changed_by = u.id
       LEFT JOIN roles r ON u.role_id = r.id
       WHERE sh.complaint_id = ?
       ORDER BY sh.changed_at ASC, sh.id ASC`,
      [complaintId]
    );

    const [commitmentRows] = await dbPool.query(
      `SELECT id, original_deadline, current_deadline, status
       FROM commitments
       WHERE complaint_id = ?
       ORDER BY id DESC LIMIT 1`,
      [complaintId]
    );

    const [journeyRows] = await dbPool.query(
      `SELECT je.*,
              u_act.full_name AS performed_by_name,
              u_prev.full_name AS previous_owner_name,
              u_new.full_name AS new_owner_name
       FROM complaint_journey_events je
       LEFT JOIN users u_act ON je.performed_by = u_act.id
       LEFT JOIN users u_prev ON je.previous_owner_id = u_prev.id
       LEFT JOIN users u_new ON je.new_owner_id = u_new.id
       WHERE je.complaint_id = ?
       ORDER BY je.created_at ASC, je.id ASC`,
      [complaintId]
    ).catch(() => [[]]);

    const [reopenRows] = await dbPool.query(
      `SELECT rc.*, u_r.full_name AS reopened_by_name, u_f.full_name AS assigned_faculty_name, u_a.full_name AS admin_decided_by_name
       FROM complaint_reopen_cycles rc
       LEFT JOIN users u_r ON rc.reopened_by = u_r.id
       LEFT JOIN users u_f ON rc.assigned_faculty_id = u_f.id
       LEFT JOIN users u_a ON rc.admin_decided_by = u_a.id
       WHERE rc.complaint_id = ?
       ORDER BY rc.cycle_number ASC`,
      [complaintId]
    ).catch(() => [[]]);

    const [delayRows] = await dbPool.query(
      `SELECT ddj.*, u.full_name AS submitted_by_name
       FROM deadline_delay_justifications ddj
       LEFT JOIN users u ON ddj.submitted_by = u.id
       WHERE ddj.complaint_id = ?
       ORDER BY ddj.submitted_at DESC`,
      [complaintId]
    ).catch(() => [[]]);

    const [referralRows] = await dbPool.query(
      `SELECT er.*, ed.department_name AS external_department_name, ed.portal_url
       FROM external_referrals er
       JOIN external_departments ed ON er.external_department_id = ed.id
       WHERE er.complaint_id = ?
       ORDER BY er.created_at DESC`,
      [complaintId]
    ).catch(() => [[]]);

    const observedStatuses = new Set((historyRows || []).map((h) => String(h.new_status || '').toLowerCase()));
    const currentStageKey = mapStatusToStageKey(complaint.status);
    const hasManagement = observedStatuses.has('management_pending') || observedStatuses.has('management_approved');
    const hasReopened = observedStatuses.has('reopened') || (reopenRows && reopenRows.length > 0);

    const stages = CANONICAL_STAGES
      .filter((st) => {
        if (st.key === 'management_review') return hasManagement;
        if (st.key === 'reopened' || st.key === 'reverification') return hasReopened;
        return true;
      })
      .map((st) => {
        let state = 'pending';
        if (st.key === currentStageKey) {
          state = st.key === 'final_closure' ? 'completed' : 'current';
        } else {
          const stageOrder = CANONICAL_STAGES.findIndex((x) => x.key === st.key);
          const currentOrder = CANONICAL_STAGES.findIndex((x) => x.key === currentStageKey);
          if (stageOrder >= 0 && currentOrder > stageOrder) {
            state = 'completed';
          }
        }
        return {
          ...st,
          state,
          isReopenedStage: st.key === 'reopened' || st.key === 'reverification'
        };
      });

    const lastTransitionAt =
      (historyRows && historyRows.length > 0 ? historyRows[historyRows.length - 1].changed_at : null) ||
      complaint.updated_at ||
      complaint.created_at;
    const elapsedMs = Math.max(0, Date.now() - new Date(lastTransitionAt).getTime());
    const timeInCurrentStageHours = Math.round((elapsedMs / (60 * 60 * 1000)) * 10) / 10;

    const latestCommitment = commitmentRows?.[0] || null;
    let deadlineStatus = 'none';
    if (latestCommitment?.current_deadline) {
      const diffMs = new Date(latestCommitment.current_deadline).getTime() - Date.now();
      if (diffMs < 0 && !['resolved', 'closed'].includes(String(complaint.status || '').toLowerCase())) {
        deadlineStatus = 'overdue';
      } else if (diffMs <= 72 * 60 * 60 * 1000) {
        deadlineStatus = 'approaching';
      } else {
        deadlineStatus = 'within_deadline';
      }
    }

    return {
      complaintId: complaint.id,
      complaintCode: complaint.complaint_code,
      currentStatus: complaint.status,
      currentStageKey,
      whoNeedsToAct: getWhoNeedsToAct(complaint.status, complaint),
      timeInCurrentStageHours,
      deadlineStatus,
      commitment: latestCommitment,
      stages,
      transitions: journeyRows && journeyRows.length > 0 ? journeyRows : historyRows,
      reopenCycles: reopenRows || [],
      delayJustifications: delayRows || [],
      externalReferrals: referralRows || []
    };
  }
}
