/**
 * Analytics Service
 * Provides role-scoped, real MySQL analytics for all four portal roles.
 *
 * Column name rules (verified against live schema):
 *   - complaint_assignments: use `unassigned_at IS NULL` for current assignments (no is_active)
 *   - commitments: `responsible_user_id` (not assigned_to)
 *   - deadline_extensions: `approval_status` (not status)
 *   - resolutions: `status` values: 'submitted', 'accepted', 'disputed'
 *   - complaints.closed_at: TIMESTAMP NULL — set only when complaint is accepted by student
 *
 * Metric definitions (corrected in this file):
 *
 * avg_resolution_hours
 *   BEFORE: TIMESTAMPDIFF(HOUR, created_at, updated_at) for resolved/closed rows.
 *           `updated_at` reflects any column write, not just closure — unreliable.
 *   AFTER:  TIMESTAMPDIFF(HOUR, created_at, closed_at) WHERE closed_at IS NOT NULL
 *           AND closed_at > created_at.
 *   Limitation: measures time from first submission to final acceptance (closed_at).
 *   If a complaint was reopened and re-closed, closed_at reflects the latest closure.
 *   Complaints that were resolved or rejected but never formally closed are excluded.
 *
 * overdue commitments
 *   BEFORE: SUM(status = 'active' AND current_deadline < NOW())
 *           Missed commitments explicitly set to status='overdue' by external callers.
 *   AFTER:  SUM(status = 'overdue' OR (status = 'active' AND current_deadline < NOW()))
 *           Union ensures both explicit 'overdue' flag and real-time deadline overrun
 *           are counted. Fulfilled and cancelled are excluded by the status guards.
 *
 * reopening metrics (all analytics roles)
 *   ADDED:  currently_reopened  — complaints.status = 'reopened' RIGHT NOW
 *           ever_reopened       — DISTINCT complaints that ever transitioned to 'reopened'
 *                                 per complaint_status_history (WHERE new_status='reopened').
 *           reopen_events       — Total qualifying history rows (not just distinct complaints).
 *   NOTE:   The live database contains 3 complaints currently in 'reopened' status that
 *           have NO corresponding complaint_status_history rows (they were inserted
 *           directly by test scripts). ever_reopened and reopen_events will therefore
 *           undercount until the application code consistently writes history on every
 *           status transition. This limitation is disclosed in the response.
 */

import pool from '../config/database.js';

// ─────────────────────────────────────────────────────────────────────────────
// STUDENT ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns analytics scoped to a single student's own complaints.
 * @param {number} studentUserId
 */
export async function getStudentAnalytics(studentUserId) {
  const [rows] = await pool.query(
    `SELECT
       COUNT(*)                                                       AS total,
       SUM(status = 'submitted')                                     AS submitted,
       SUM(status = 'clarification_requested')                       AS clarification_requested,
       SUM(status = 'admin_verified')                                AS admin_verified,
       SUM(status = 'hod_verified')                                  AS hod_verified,
       SUM(status = 'management_pending')                            AS management_pending,
       SUM(status = 'management_approved')                           AS management_approved,
       SUM(status = 'management_rejected')                           AS management_rejected,
       SUM(status = 'management_clarification')                      AS management_clarification,
       SUM(status = 'under_review')                                  AS under_review,
       SUM(status = 'approved')                                      AS approved,
       SUM(status = 'assigned')                                      AS assigned,
       SUM(status = 'in_progress')                                   AS in_progress,
       SUM(status = 'awaiting_verification')                         AS awaiting_verification,
       SUM(status = 'reopened')                                      AS reopened,
       SUM(status = 'resolved')                                      AS resolved,
       SUM(status = 'closed')                                        AS closed,
       SUM(status = 'rejected')                                      AS rejected,
       SUM(status IN ('resolved','closed'))                          AS resolved_or_closed,
       SUM(severity = 'high')                                        AS high_severity,
       SUM(severity = 'medium')                                      AS medium_severity,
       SUM(severity = 'low')                                         AS low_severity,
       -- CORRECTED: use closed_at (set at student acceptance) instead of updated_at
       ROUND(AVG(CASE
         WHEN closed_at IS NOT NULL AND closed_at > created_at
         THEN TIMESTAMPDIFF(HOUR, created_at, closed_at)
       END), 2)                                                      AS avg_resolution_hours
     FROM complaints
     WHERE COALESCE(reporter_user_id, student_id) = ?`,
    [studentUserId]
  );

  // Reopening metrics from complaint_status_history (source of truth for transitions)
  const [[reopenHistory]] = await pool.query(
    `SELECT
       COUNT(DISTINCT complaint_id) AS ever_reopened,
       COUNT(*)                     AS reopen_events
     FROM complaint_status_history
     WHERE new_status = 'reopened'
       AND complaint_id IN (SELECT id FROM complaints WHERE COALESCE(reporter_user_id, student_id) = ?)`,
    [studentUserId]
  );

  const stats = rows[0];

  // Recent 5 complaints
  const [recent] = await pool.query(
    `SELECT c.id, c.complaint_code, c.title,
            cat.category_name AS category,
            c.severity, c.status, c.created_at, c.closed_at
     FROM complaints c
     LEFT JOIN categories cat ON c.category_id = cat.id
     WHERE COALESCE(c.reporter_user_id, c.student_id) = ?
     ORDER BY c.created_at DESC
     LIMIT 5`,
    [studentUserId]
  );

  return {
    total: Number(stats.total) || 0,
    by_status: {
      submitted:                Number(stats.submitted) || 0,
      clarification_requested:  Number(stats.clarification_requested) || 0,
      admin_verified:           Number(stats.admin_verified) || 0,
      hod_verified:             Number(stats.hod_verified) || 0,
      management_pending:       Number(stats.management_pending) || 0,
      management_approved:      Number(stats.management_approved) || 0,
      management_rejected:      Number(stats.management_rejected) || 0,
      management_clarification: Number(stats.management_clarification) || 0,
      under_review:             Number(stats.under_review) || 0,
      approved:               Number(stats.approved) || 0,
      assigned:               Number(stats.assigned) || 0,
      in_progress:            Number(stats.in_progress) || 0,
      awaiting_verification:  Number(stats.awaiting_verification) || 0,
      reopened:               Number(stats.reopened) || 0,
      resolved:               Number(stats.resolved) || 0,
      closed:                 Number(stats.closed) || 0,
      rejected:               Number(stats.rejected) || 0,
    },
    resolved_or_closed:       Number(stats.resolved_or_closed) || 0,
    by_severity: {
      high:   Number(stats.high_severity) || 0,
      medium: Number(stats.medium_severity) || 0,
      low:    Number(stats.low_severity) || 0,
    },
    // null when no complaint has been formally closed via student acceptance
    avg_resolution_hours:     stats.avg_resolution_hours !== null ? Number(stats.avg_resolution_hours) : null,
    reopen_metrics: {
      currently_reopened: Number(stats.reopened) || 0,
      ever_reopened:      Number(reopenHistory.ever_reopened) || 0,
      reopen_events:      Number(reopenHistory.reopen_events) || 0,
    },
    recent_complaints:        recent,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// STAFF ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns analytics scoped to complaints currently assigned to this staff member.
 * @param {number} staffUserId
 */
export async function getStaffAnalytics(staffUserId) {
  // Complaints currently assigned (active assignment: unassigned_at IS NULL)
  const [assignedRows] = await pool.query(
    `SELECT
       COUNT(DISTINCT ca.complaint_id)                                              AS currently_assigned,
       SUM(CASE WHEN c.status = 'in_progress' THEN 1 ELSE 0 END)                  AS in_progress,
       SUM(CASE WHEN c.status = 'awaiting_verification' THEN 1 ELSE 0 END)        AS awaiting_verification,
       SUM(CASE WHEN c.status IN ('resolved','closed') THEN 1 ELSE 0 END)         AS resolved_or_closed,
       SUM(CASE WHEN c.severity = 'high' THEN 1 ELSE 0 END)                       AS high_severity
     FROM complaint_assignments ca
     JOIN complaints c ON ca.complaint_id = c.id
     WHERE ca.assigned_to = ?
       AND ca.unassigned_at IS NULL`,
    [staffUserId]
  );

  // All-time assigned (ever assigned to this staff)
  const [allTimeRows] = await pool.query(
    `SELECT COUNT(DISTINCT complaint_id) AS total_ever_assigned
     FROM complaint_assignments
     WHERE assigned_to = ?`,
    [staffUserId]
  );

  // Commitment stats
  // CORRECTED overdue: union of explicit 'overdue' status and real-time deadline overrun
  const [commitRows] = await pool.query(
    `SELECT
       COUNT(*)                                                                                AS total,
       SUM(status = 'active')                                                                 AS active,
       SUM(status = 'fulfilled')                                                              AS fulfilled,
       SUM(status = 'cancelled')                                                              AS cancelled,
       SUM(status = 'overdue' OR (status = 'active' AND current_deadline < NOW()))            AS overdue
     FROM commitments
     WHERE responsible_user_id = ?`,
    [staffUserId]
  );

  // Extension stats
  const [extRows] = await pool.query(
    `SELECT
       COUNT(*)                                            AS total_requested,
       SUM(approval_status = 'approved')                  AS approved,
       SUM(approval_status = 'rejected')                  AS rejected,
       SUM(approval_status = 'pending')                   AS pending
     FROM deadline_extensions de
     JOIN commitments c ON de.commitment_id = c.id
     WHERE c.responsible_user_id = ?`,
    [staffUserId]
  );

  // Resolution stats
  const [resRows] = await pool.query(
    `SELECT
       COUNT(*)                                            AS total_submitted,
       SUM(r.status = 'accepted')                         AS accepted,
       SUM(r.status = 'disputed')                         AS disputed
     FROM resolutions r
     WHERE r.submitted_by = ?`,
    [staffUserId]
  );

  // Recent 5 currently assigned complaints
  const [recentAssigned] = await pool.query(
    `SELECT c.id, c.complaint_code, c.title,
            d.department_name AS department,
            c.severity, c.status, ca.assigned_at
     FROM complaint_assignments ca
     JOIN complaints c ON ca.complaint_id = c.id
     LEFT JOIN departments d ON c.department_id = d.id
     WHERE ca.assigned_to = ?
       AND ca.unassigned_at IS NULL
     ORDER BY ca.assigned_at DESC
     LIMIT 5`,
    [staffUserId]
  );

  const a  = assignedRows[0];
  const cm = commitRows[0];
  const ex = extRows[0];
  const rs = resRows[0];

  return {
    assigned_complaints: {
      currently_assigned:     Number(a.currently_assigned) || 0,
      total_ever_assigned:    Number(allTimeRows[0].total_ever_assigned) || 0,
      in_progress:            Number(a.in_progress) || 0,
      awaiting_verification:  Number(a.awaiting_verification) || 0,
      resolved_or_closed:     Number(a.resolved_or_closed) || 0,
      high_severity:          Number(a.high_severity) || 0,
    },
    commitments: {
      total:     Number(cm.total) || 0,
      active:    Number(cm.active) || 0,
      fulfilled: Number(cm.fulfilled) || 0,
      cancelled: Number(cm.cancelled) || 0,
      // CORRECTED: status='overdue' OR (status='active' AND current_deadline < NOW())
      overdue:   Number(cm.overdue) || 0,
    },
    extensions: {
      total_requested: Number(ex.total_requested) || 0,
      approved:        Number(ex.approved) || 0,
      rejected:        Number(ex.rejected) || 0,
      pending:         Number(ex.pending) || 0,
    },
    resolutions: {
      total_submitted: Number(rs.total_submitted) || 0,
      accepted:        Number(rs.accepted) || 0,
      disputed:        Number(rs.disputed) || 0,
    },
    recent_assigned_complaints: recentAssigned,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// HOD ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns analytics scoped to the HOD's own department.
 * @param {number} hodUserId - Used for identity verification only; analytics are dept-scoped.
 * @param {number} departmentId
 */
export async function getHodAnalytics(hodUserId, departmentId) {
  // Overall complaint totals for this department
  const [totals] = await pool.query(
    `SELECT
       COUNT(*)                                                   AS total,
       SUM(status = 'submitted')                                  AS submitted,
       SUM(status = 'admin_verified')                             AS admin_verified,
       SUM(status = 'hod_verified')                               AS hod_verified,
       SUM(status = 'under_review')                              AS under_review,
       SUM(status = 'approved')                                   AS approved,
       SUM(status = 'assigned')                                   AS assigned,
       SUM(status = 'in_progress')                               AS in_progress,
       SUM(status = 'awaiting_verification')                     AS awaiting_verification,
       SUM(status = 'reopened')                                   AS reopened,
       SUM(status = 'resolved')                                   AS resolved,
       SUM(status = 'closed')                                     AS closed,
       SUM(status = 'rejected')                                   AS rejected,
       SUM(status IN ('resolved','closed'))                       AS resolved_or_closed,
       SUM(severity = 'high')                                     AS high_severity,
       SUM(severity = 'medium')                                   AS medium_severity,
       SUM(severity = 'low')                                      AS low_severity
     FROM complaints
     WHERE department_id = ?`,
    [departmentId]
  );

  // Category distribution
  const [catDist] = await pool.query(
    `SELECT cat.category_name, COUNT(*) AS count
     FROM complaints c
     JOIN categories cat ON c.category_id = cat.id
     WHERE c.department_id = ?
     GROUP BY cat.id, cat.category_name
     ORDER BY count DESC`,
    [departmentId]
  );

  // Staff workload: active assignments to staff in this department
  const [staffWorkload] = await pool.query(
    `SELECT
       u.id AS staff_id,
       u.full_name,
       COUNT(ca.complaint_id) AS active_assignments,
       SUM(CASE WHEN c.status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress
     FROM users u
     JOIN roles r ON u.role_id = r.id
     LEFT JOIN complaint_assignments ca ON ca.assigned_to = u.id AND ca.unassigned_at IS NULL
     LEFT JOIN complaints c ON ca.complaint_id = c.id
     WHERE u.department_id = ?
       AND r.role_name = 'Staff'
       AND u.is_active = 1
     GROUP BY u.id, u.full_name
     ORDER BY active_assignments DESC`,
    [departmentId]
  );

  // Pending extension requests for dept complaints
  const [extPending] = await pool.query(
    `SELECT COUNT(*) AS pending_extensions
     FROM deadline_extensions de
     JOIN commitments cm ON de.commitment_id = cm.id
     JOIN complaints c ON cm.complaint_id = c.id
     WHERE c.department_id = ?
       AND de.approval_status = 'pending'`,
    [departmentId]
  );

  // Monthly trend (last 6 months)
  const [monthlyTrend] = await pool.query(
    `SELECT
       DATE_FORMAT(created_at, '%Y-%m') AS month,
       COUNT(*) AS count
     FROM complaints
     WHERE department_id = ?
       AND created_at >= DATE_SUB(NOW(), INTERVAL 6 MONTH)
     GROUP BY month
     ORDER BY month ASC`,
    [departmentId]
  );

  // Reopening metrics: current state + history (dept-scoped)
  const [[reopenHistory]] = await pool.query(
    `SELECT
       COUNT(DISTINCT csh.complaint_id) AS ever_reopened,
       COUNT(*)                         AS reopen_events
     FROM complaint_status_history csh
     JOIN complaints c ON csh.complaint_id = c.id
     WHERE csh.new_status = 'reopened'
       AND c.department_id = ?`,
    [departmentId]
  );

  const t = totals[0];
  return {
    department_id: departmentId,
    total: Number(t.total) || 0,
    by_status: {
      submitted:             Number(t.submitted) || 0,
      admin_verified:        Number(t.admin_verified) || 0,
      hod_verified:          Number(t.hod_verified) || 0,
      under_review:          Number(t.under_review) || 0,
      approved:              Number(t.approved) || 0,
      assigned:              Number(t.assigned) || 0,
      in_progress:           Number(t.in_progress) || 0,
      awaiting_verification: Number(t.awaiting_verification) || 0,
      reopened:              Number(t.reopened) || 0,
      resolved:              Number(t.resolved) || 0,
      closed:                Number(t.closed) || 0,
      rejected:              Number(t.rejected) || 0,
    },
    resolved_or_closed:      Number(t.resolved_or_closed) || 0,
    by_severity: {
      high:   Number(t.high_severity) || 0,
      medium: Number(t.medium_severity) || 0,
      low:    Number(t.low_severity) || 0,
    },
    pending_extension_requests: Number(extPending[0].pending_extensions) || 0,
    category_distribution:   catDist,
    staff_workload:          staffWorkload,
    monthly_trend:           monthlyTrend,
    reopen_metrics: {
      currently_reopened: Number(t.reopened) || 0,
      ever_reopened:      Number(reopenHistory.ever_reopened) || 0,
      reopen_events:      Number(reopenHistory.reopen_events) || 0,
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN ANALYTICS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Returns institution-wide analytics.
 * @param {{ date_from?: string, date_to?: string }} filters - ISO date strings (optional)
 */
export async function getAdminAnalytics({ date_from, date_to } = {}) {
  // Build date range filter
  const dateParams = [];
  let dateClause = '';
  if (date_from) {
    dateClause += ' AND c.created_at >= ?';
    dateParams.push(date_from);
  }
  if (date_to) {
    dateClause += ' AND c.created_at <= ?';
    dateParams.push(date_to + ' 23:59:59');
  }

  // Institution-wide complaint totals
  const [totals] = await pool.query(
    `SELECT
       COUNT(*)                                                       AS total,
       SUM(c.status = 'submitted')                                   AS submitted,
       SUM(c.status = 'clarification_requested')                     AS clarification_requested,
       SUM(c.status = 'admin_verified')                              AS admin_verified,
       SUM(c.status = 'hod_verified')                                AS hod_verified,
       SUM(c.status = 'management_pending')                          AS management_pending,
       SUM(c.status = 'management_approved')                         AS management_approved,
       SUM(c.status = 'management_rejected')                         AS management_rejected,
       SUM(c.status = 'management_clarification')                    AS management_clarification,
       SUM(c.status = 'under_review')                                AS under_review,
       SUM(c.status = 'approved')                                    AS approved,
       SUM(c.status = 'assigned')                                    AS assigned,
       SUM(c.status = 'in_progress')                                 AS in_progress,
       SUM(c.status = 'awaiting_verification')                       AS awaiting_verification,
       SUM(c.status = 'reopened')                                    AS reopened,
       SUM(c.status = 'resolved')                                    AS resolved,
       SUM(c.status = 'closed')                                      AS closed,
       SUM(c.status = 'rejected')                                    AS rejected,
       SUM(c.status IN ('resolved','closed'))                        AS resolved_or_closed,
       SUM(c.severity = 'high')                                      AS high_severity,
       SUM(c.severity = 'medium')                                    AS medium_severity,
       SUM(c.severity = 'low')                                       AS low_severity,
       -- CORRECTED: closed_at instead of updated_at; excludes complaints with no formal closure
       ROUND(AVG(CASE
         WHEN c.closed_at IS NOT NULL AND c.closed_at > c.created_at
         THEN TIMESTAMPDIFF(HOUR, c.created_at, c.closed_at)
       END), 2)                                                      AS avg_resolution_hours
     FROM complaints c
     WHERE 1=1 ${dateClause}`,
    dateParams
  );

  // Department-wise breakdown
  const [deptBreakdown] = await pool.query(
    `SELECT
       d.id AS department_id,
       d.department_name,
       COUNT(c.id)                                               AS total,
       SUM(c.status IN ('resolved','closed'))                   AS resolved_or_closed,
       SUM(c.status NOT IN ('resolved','closed','rejected'))    AS unresolved,
       SUM(c.status IN ('submitted','clarification_requested','under_review','approved')) AS pending,
       SUM(c.severity = 'high')                                 AS high_severity
     FROM departments d
     LEFT JOIN complaints c ON c.department_id = d.id ${dateClause.replace(/c\./g, 'c.')}
     WHERE d.is_active = 1
     GROUP BY d.id, d.department_name
     ORDER BY total DESC`,
    [...dateParams]
  );

  // Category distribution
  const [catDist] = await pool.query(
    `SELECT cat.category_name, COUNT(c.id) AS count
     FROM complaints c
     JOIN categories cat ON c.category_id = cat.id
     WHERE 1=1 ${dateClause}
     GROUP BY cat.id, cat.category_name
     ORDER BY count DESC`,
    dateParams
  );

  // Monthly trend (last 12 months or within date range)
  const [monthlyTrend] = await pool.query(
    `SELECT
       DATE_FORMAT(c.created_at, '%Y-%m') AS month,
       COUNT(*) AS count,
       SUM(c.status IN ('resolved','closed')) AS resolved
     FROM complaints c
     WHERE c.created_at >= DATE_SUB(NOW(), INTERVAL 12 MONTH) ${dateClause}
     GROUP BY month
     ORDER BY month ASC`,
    dateParams
  );

  // User counts (canonical six-role + legacy compatibility)
  const [userCounts] = await pool.query(
    `SELECT
       COUNT(*) AS total_users,
       SUM(CASE WHEN r.role_name = 'Student' THEN 1 ELSE 0 END)                          AS students,
       SUM(CASE WHEN r.role_name IN ('Staff', 'Faculty') THEN 1 ELSE 0 END)              AS staff,
       SUM(CASE WHEN r.role_name = 'Faculty Admin' THEN 1 ELSE 0 END)                    AS faculty_admins,
       SUM(CASE WHEN r.role_name IN ('Department Head', 'HOD') THEN 1 ELSE 0 END)        AS hods,
       SUM(CASE WHEN r.role_name = 'Management' THEN 1 ELSE 0 END)                       AS managements,
       SUM(CASE WHEN r.role_name IN ('Administrator', 'System Admin') THEN 1 ELSE 0 END) AS admins,
       SUM(CASE WHEN u.is_active = 1 THEN 1 ELSE 0 END)                                  AS active_users
     FROM users u
     JOIN roles r ON u.role_id = r.id`
  );

  // Management requests (strictly complaints explicitly forwarded by HOD)
  const [mgmtStats] = await pool.query(
    `SELECT
       COUNT(*)                                       AS total,
       SUM(decision = 'pending')                      AS pending,
       SUM(decision = 'approved')                     AS approved,
       SUM(decision = 'rejected')                     AS rejected,
       SUM(decision = 'clarification_requested')      AS clarification_requested
     FROM management_requests`
  );

  // Commitment performance
  // CORRECTED overdue: union of explicit 'overdue' status and real-time deadline overrun
  const [commitStats] = await pool.query(
    `SELECT
       COUNT(*)                                                                     AS total,
       SUM(status = 'active')                                                      AS active,
       SUM(status = 'fulfilled')                                                   AS fulfilled,
       SUM(status = 'cancelled')                                                   AS cancelled,
       SUM(status = 'overdue' OR (status = 'active' AND current_deadline < NOW())) AS overdue
     FROM commitments`
  );

  // Extension performance
  const [extStats] = await pool.query(
    `SELECT
       COUNT(*)                                      AS total,
       SUM(approval_status = 'pending')              AS pending,
       SUM(approval_status = 'approved')             AS approved,
       SUM(approval_status = 'rejected')             AS rejected
     FROM deadline_extensions`
  );

  // Resolution performance
  const [resStats] = await pool.query(
    `SELECT
       COUNT(*)                                      AS total,
       SUM(status = 'submitted')                     AS submitted,
       SUM(status = 'accepted')                      AS accepted,
       SUM(status = 'disputed')                      AS disputed
     FROM resolutions`
  );

  // Institution-wide reopening metrics from complaint_status_history
  // The date filter applies to complaints at time of creation, not to history events.
  // History rows are not date-filtered because a reopen event may occur after submission.
  const [[reopenHistory]] = await pool.query(
    `SELECT
       COUNT(DISTINCT csh.complaint_id) AS ever_reopened,
       COUNT(*)                         AS reopen_events
     FROM complaint_status_history csh
     WHERE csh.new_status = 'reopened'`
  );

  // current_reopened is the institution-wide current count, subject to date filter if applied
  const [[currentlyReopened]] = await pool.query(
    `SELECT SUM(c.status = 'reopened') AS currently_reopened
     FROM complaints c
     WHERE 1=1 ${dateClause}`,
    dateParams
  );

  // Average first-assignment lag (global, no date filter — complaint must have an assignment)
  const [[avgAssignLag]] = await pool.query(
    `SELECT ROUND(AVG(TIMESTAMPDIFF(HOUR, c.created_at, fa.first_assigned_at)), 2) AS avg_hours
     FROM complaints c
     JOIN (
       SELECT complaint_id, MIN(assigned_at) AS first_assigned_at
       FROM complaint_assignments
       GROUP BY complaint_id
     ) fa ON c.id = fa.complaint_id`
  );

  const t = totals[0];
  const u = userCounts[0];
  const mg = mgmtStats[0] || {};
  const cm = commitStats[0];
  const ex = extStats[0];
  const rs = resStats[0];

  const total = Number(t.total) || 0;
  const resolvedOrClosed = Number(t.resolved_or_closed) || 0;

  return {
    complaint_totals: {
      total,
      by_status: {
        submitted:                Number(t.submitted) || 0,
        clarification_requested:  Number(t.clarification_requested) || 0,
        admin_verified:           Number(t.admin_verified) || 0,
        hod_verified:             Number(t.hod_verified) || 0,
        management_pending:       Number(t.management_pending) || 0,
        management_approved:      Number(t.management_approved) || 0,
        management_rejected:      Number(t.management_rejected) || 0,
        management_clarification: Number(t.management_clarification) || 0,
        under_review:             Number(t.under_review) || 0,
        approved:                 Number(t.approved) || 0,
        assigned:                 Number(t.assigned) || 0,
        in_progress:              Number(t.in_progress) || 0,
        awaiting_verification:    Number(t.awaiting_verification) || 0,
        reopened:                 Number(t.reopened) || 0,
        resolved:                 Number(t.resolved) || 0,
        closed:                   Number(t.closed) || 0,
        rejected:                 Number(t.rejected) || 0,
      },
      resolved_or_closed: resolvedOrClosed,
      resolution_rate: total > 0 ? Math.round((resolvedOrClosed / total) * 100) : 0,
      by_severity: {
        high:   Number(t.high_severity) || 0,
        medium: Number(t.medium_severity) || 0,
        low:    Number(t.low_severity) || 0,
      },
      // CORRECTED: uses closed_at; null when no complaint has been formally closed in range
      avg_resolution_hours: t.avg_resolution_hours !== null ? Number(t.avg_resolution_hours) : null,
    },
    department_breakdown: deptBreakdown,
    category_distribution: catDist,
    monthly_trend: monthlyTrend,
    user_counts: {
      total_users:  Number(u.total_users) || 0,
      active_users: Number(u.active_users) || 0,
      students:     Number(u.students) || 0,
      staff:        Number(u.staff) || 0,
      hods:         Number(u.hods) || 0,
      admins:       Number(u.admins) || 0,
      by_role: {
        Student:        Number(u.students) || 0,
        Faculty:        Number(u.staff) || 0,
        'Faculty Admin': Number(u.faculty_admins) || 0,
        HOD:            Number(u.hods) || 0,
        Management:     Number(u.managements) || 0,
        'System Admin': Number(u.admins) || 0,
      },
    },
    management_requests: {
      total:                   Number(mg.total) || 0,
      pending:                 Number(mg.pending) || 0,
      approved:                Number(mg.approved) || 0,
      rejected:                Number(mg.rejected) || 0,
      clarification_requested: Number(mg.clarification_requested) || 0,
    },
    commitment_performance: {
      total:     Number(cm.total) || 0,
      active:    Number(cm.active) || 0,
      fulfilled: Number(cm.fulfilled) || 0,
      cancelled: Number(cm.cancelled) || 0,
      // CORRECTED: status='overdue' OR (status='active' AND current_deadline < NOW())
      overdue:   Number(cm.overdue) || 0,
    },
    extension_performance: {
      total:    Number(ex.total) || 0,
      pending:  Number(ex.pending) || 0,
      approved: Number(ex.approved) || 0,
      rejected: Number(ex.rejected) || 0,
    },
    resolution_performance: {
      total:     Number(rs.total) || 0,
      submitted: Number(rs.submitted) || 0,
      accepted:  Number(rs.accepted) || 0,
      disputed:  Number(rs.disputed) || 0,
    },
    reopen_metrics: {
      currently_reopened: Number(currentlyReopened.currently_reopened) || 0,
      ever_reopened:      Number(reopenHistory.ever_reopened) || 0,
      reopen_events:      Number(reopenHistory.reopen_events) || 0,
    },
    avg_first_assignment_hours: avgAssignLag.avg_hours !== null ? Number(avgAssignLag.avg_hours) : null,
    filters_applied: { date_from: date_from || null, date_to: date_to || null },
  };
}
