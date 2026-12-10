import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { CANONICAL_ROLES, normalizeCanonicalRole } from '../utils/roles.js';

function resolvePeriodBounds({ period = 'monthly', date_from = null, date_to = null } = {}) {
  const now = new Date();
  const toIsoDate = (d) => d.toISOString().slice(0, 10);

  if (period === 'daily') {
    const today = toIsoDate(now);
    return { from: `${today} 00:00:00`, to: `${today} 23:59:59`, label: `Daily (${today})` };
  }
  if (period === 'yearly') {
    const year = now.getUTCFullYear();
    return { from: `${year}-01-01 00:00:00`, to: `${year}-12-31 23:59:59`, label: `Yearly (${year})` };
  }
  if (period === 'custom' && date_from && date_to) {
    return {
      from: `${String(date_from).slice(0, 10)} 00:00:00`,
      to: `${String(date_to).slice(0, 10)} 23:59:59`,
      label: `Custom (${String(date_from).slice(0, 10)} to ${String(date_to).slice(0, 10)})`
    };
  }
  // Default: monthly
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const lastDay = new Date(Date.UTC(year, now.getUTCMonth() + 1, 0)).getUTCDate();
  return {
    from: `${year}-${month}-01 00:00:00`,
    to: `${year}-${month}-${String(lastDay).padStart(2, '0')} 23:59:59`,
    label: `Monthly (${year}-${month})`
  };
}

function escapeCsvCell(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export class ReportingService {
  static async getUnifiedReport(user, query = {}, dbPool = pool) {
    const role = normalizeCanonicalRole(user?.role);
    const allowed = new Set([
      CANONICAL_ROLES.HOD,
      CANONICAL_ROLES.MANAGEMENT,
      CANONICAL_ROLES.FACULTY_ADMIN,
      CANONICAL_ROLES.SYSTEM_ADMIN
    ]);
    if (!allowed.has(role)) {
      throw ApiError.forbidden('Reporting is restricted to HOD, Management, Faculty Admin, and System Admin.');
    }

    const bounds = resolvePeriodBounds(query);
    const where = ['c.created_at >= ?', 'c.created_at <= ?'];
    const params = [bounds.from, bounds.to];

    if (role === CANONICAL_ROLES.HOD) {
      if (!user.department_id) {
        throw ApiError.badRequest('HOD account has no assigned department.');
      }
      where.push('c.department_id = ?');
      params.push(Number(user.department_id));
    } else if (query.department_id) {
      where.push('c.department_id = ?');
      params.push(Number(query.department_id));
    }

    if (query.status && query.status !== 'All') {
      where.push('c.status = ?');
      params.push(String(query.status));
    }
    if (query.priority && query.priority !== 'All') {
      where.push('c.priority_level = ?');
      params.push(String(query.priority).toLowerCase());
    }

    const whereSql = `WHERE ${where.join(' AND ')}`;

    const [[summaryRow]] = await dbPool.query(
      `SELECT
         COUNT(*) AS total_complaints,
         SUM(CASE WHEN c.status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_complaints,
         SUM(CASE WHEN c.status IN ('submitted', 'clarification_requested', 'under_review', 'admin_verified', 'hod_verified') THEN 1 ELSE 0 END) AS pending_complaints,
         SUM(CASE WHEN c.status IN ('assigned', 'in_progress') THEN 1 ELSE 0 END) AS in_progress_complaints,
         SUM(CASE WHEN c.status = 'awaiting_verification' THEN 1 ELSE 0 END) AS awaiting_verification_complaints,
         SUM(CASE WHEN c.status IN ('management_pending', 'management_approved', 'management_rejected', 'management_clarification') THEN 1 ELSE 0 END) AS forwarded_to_management,
         SUM(CASE WHEN c.status = 'management_pending' THEN 1 ELSE 0 END) AS awaiting_management_decision,
         SUM(CASE WHEN EXISTS (SELECT 1 FROM complaint_assignments ca WHERE ca.complaint_id = c.id AND ca.unassigned_at IS NULL) THEN 1 ELSE 0 END) AS assigned_to_faculty,
         SUM(CASE WHEN c.status = 'reopened' THEN 1 ELSE 0 END) AS reopened_complaints,
         SUM(CASE WHEN c.status = 'rejected' THEN 1 ELSE 0 END) AS rejected_complaints,
         SUM(CASE WHEN EXISTS (
           SELECT 1 FROM commitments cm WHERE cm.complaint_id = c.id AND cm.status = 'overdue'
         ) OR (
           EXISTS (SELECT 1 FROM commitments cm2 WHERE cm2.complaint_id = c.id AND cm2.status = 'active' AND cm2.current_deadline < NOW())
           AND c.status NOT IN ('resolved', 'closed', 'rejected')
         ) THEN 1 ELSE 0 END) AS overdue_complaints,
         SUM(CASE WHEN EXISTS (
           SELECT 1 FROM commitments cm3 WHERE cm3.complaint_id = c.id AND cm3.status = 'active'
             AND cm3.current_deadline > NOW() AND cm3.current_deadline <= DATE_ADD(NOW(), INTERVAL 72 HOUR)
         ) THEN 1 ELSE 0 END) AS approaching_deadline_complaints,
         ROUND(AVG(CASE WHEN c.closed_at IS NOT NULL THEN TIMESTAMPDIFF(HOUR, c.created_at, c.closed_at) ELSE NULL END), 1) AS avg_resolution_hours
       FROM complaints c
       ${whereSql}`,
      params
    );

    const [deptDistribution] = await dbPool.query(
      `SELECT COALESCE(d.department_name, 'Unassigned') AS department_name, COUNT(*) AS count
       FROM complaints c
       LEFT JOIN departments d ON c.department_id = d.id
       ${whereSql}
       GROUP BY d.id, d.department_name
       ORDER BY count DESC`,
      params
    );

    const [priorityDistribution] = await dbPool.query(
      `SELECT COALESCE(c.priority_level, 'medium') AS priority_level, COUNT(*) AS count
       FROM complaints c
       ${whereSql}
       GROUP BY c.priority_level`,
      params
    );

    const [complaints] = await dbPool.query(
      `SELECT
         c.id,
         c.complaint_code,
         c.title,
         c.status,
         c.priority_level,
         c.location,
         c.is_confidential,
         c.created_at,
         c.closed_at,
         d.department_name,
         cat.category_name,
         staff.full_name AS assigned_faculty_name,
         (SELECT cm.current_deadline FROM commitments cm WHERE cm.complaint_id = c.id ORDER BY cm.id DESC LIMIT 1) AS commitment_deadline
       FROM complaints c
       LEFT JOIN departments d ON c.department_id = d.id
       LEFT JOIN categories cat ON c.category_id = cat.id
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       LEFT JOIN users staff ON ca.assigned_to = staff.id
       ${whereSql}
       ORDER BY c.created_at DESC
       LIMIT 200`,
      params
    );

    let repeatedIssuesCount = 0;
    try {
      const clusterParams = role === CANONICAL_ROLES.HOD ? [Number(user.department_id)] : [];
      const [[clusterRow]] = await dbPool.query(
        `SELECT COUNT(*) AS cluster_count FROM complaint_cluster_groups
         WHERE unique_reporter_count >= 2${role === CANONICAL_ROLES.HOD ? ' AND department_id = ?' : ''}`,
        clusterParams
      );
      repeatedIssuesCount = Number(clusterRow?.cluster_count || 0);
    } catch {
      repeatedIssuesCount = 0;
    }

    return {
      period: query.period || 'monthly',
      periodLabel: bounds.label,
      bounds: { from: bounds.from, to: bounds.to },
      summary: {
        total_complaints: Number(summaryRow?.total_complaints || 0),
        resolved_complaints: Number(summaryRow?.resolved_complaints || 0),
        pending_complaints: Number(summaryRow?.pending_complaints || 0),
        in_progress_complaints: Number(summaryRow?.in_progress_complaints || 0),
        awaiting_verification_complaints: Number(summaryRow?.awaiting_verification_complaints || 0),
        forwarded_to_management: Number(summaryRow?.forwarded_to_management || 0),
        awaiting_management_decision: Number(summaryRow?.awaiting_management_decision || 0),
        assigned_to_faculty: Number(summaryRow?.assigned_to_faculty || 0),
        reopened_complaints: Number(summaryRow?.reopened_complaints || 0),
        rejected_complaints: Number(summaryRow?.rejected_complaints || 0),
        overdue_complaints: Number(summaryRow?.overdue_complaints || 0),
        approaching_deadline_complaints: Number(summaryRow?.approaching_deadline_complaints || 0),
        avg_resolution_hours: summaryRow?.avg_resolution_hours !== null ? Number(summaryRow.avg_resolution_hours) : null,
        repeated_issue_groups: repeatedIssuesCount
      },
      departmentDistribution: deptDistribution || [],
      priorityDistribution: priorityDistribution || [],
      complaints: (complaints || []).map((c) => ({
        ...c,
        is_confidential: Boolean(c.is_confidential)
      }))
    };
  }

  static async exportCsvReport(user, query = {}, dbPool = pool) {
    const report = await this.getUnifiedReport(user, query, dbPool);
    const headers = [
      'Complaint Code',
      'Title',
      'Category',
      'Department',
      'Priority',
      'Status',
      'Assigned Faculty',
      'Location',
      'Commitment Deadline',
      'Submitted At',
      'Closed At'
    ];
    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const c of report.complaints) {
      lines.push(
        [
          c.complaint_code,
          c.title,
          c.category_name || '',
          c.department_name || '',
          c.priority_level || '',
          c.status,
          c.assigned_faculty_name || 'Unassigned',
          c.location || '',
          c.commitment_deadline || '',
          c.created_at || '',
          c.closed_at || ''
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
    return {
      filename: `crl-report-${report.period}-${new Date().toISOString().slice(0, 10)}.csv`,
      csv: lines.join('\r\n')
    };
  }
}
