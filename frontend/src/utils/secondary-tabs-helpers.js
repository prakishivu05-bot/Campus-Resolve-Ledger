import { normalizeComplaint } from './complaint-normalizer.js';

export const ADMIN_STATUS_LABELS = {
  submitted: 'Submitted',
  clarification_requested: 'Clarification Requested',
  admin_verified: 'Pending HOD Verification',
  hod_verified: 'HOD Verified',
  management_pending: 'Management Pending',
  management_approved: 'Management Approved',
  management_rejected: 'Management Rejected',
  management_clarification: 'Management Clarification',
  under_review: 'Under Review',
  assigned: 'Assigned',
  in_progress: 'In Progress',
  awaiting_verification: 'Awaiting Verification',
  reopened: 'Reopened',
  resolved: 'Resolved',
  closed: 'Closed',
  rejected: 'Rejected',
};

const HISTORICAL_RAW_STATUSES = new Set(['resolved', 'closed', 'rejected']);

export function formatDisplayDate(value) {
  if (!value) return 'Not available';
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(value);
  }
}

export function formatJoinedDate(value) {
  if (!value) return 'Not available';
  try {
    const d = new Date(value);
    if (isNaN(d.getTime())) return String(value);
    return d.toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return 'Not available';
  }
}

export function mapAdminComplaintRow(row) {
  if (!row) return null;
  const rawStatus = (row.status || 'submitted').toLowerCase();
  const rawSev = (row.severity || row.priority_level || 'medium').toLowerCase();
  let priority = 'Medium';
  if (rawSev === 'low') priority = 'Low';
  else if (rawSev === 'high' || rawSev === 'critical' || rawSev === 'urgent') priority = 'High';

  return {
    numericId: row.id,
    id: row.complaint_code || (row.id ? `CLR-${String(row.id).padStart(4, '0')}` : 'CLR-0000'),
    title: row.title || 'Untitled Complaint',
    student: row.student_name || row.student_identifier || 'Registered Student',
    usn: row.student_identifier || '—',
    department: row.department_name || 'Unassigned',
    department_id: row.department_id || null,
    category: row.category_name || 'General',
    priority,
    date: formatDisplayDate(row.created_at),
    location: row.location || 'Not specified',
    description: row.description || '',
    rawStatus,
    status: ADMIN_STATUS_LABELS[rawStatus] || row.status || 'Submitted',
    assignedStaff: row.current_assigned_staff_name || 'Unassigned',
    history: Array.isArray(row.status_history)
      ? row.status_history.map((h) => ({
          label: `${ADMIN_STATUS_LABELS[h.previous_status] || h.previous_status || 'Initial'} → ${ADMIN_STATUS_LABELS[h.new_status] || h.new_status}`,
          date: formatDisplayDate(h.changed_at),
          remarks: h.remarks || null,
          completed: true,
        }))
      : [],
  };
}

export function filterHistoricalComplaints(items) {
  return (Array.isArray(items) ? items : [])
    .map(normalizeComplaint)
    .filter((c) => c && HISTORICAL_RAW_STATUSES.has(c.rawStatus));
}

export function buildStudentProfileData(user) {
  if (!user) return null;
  return {
    fullName: user.full_name || 'Not available',
    usn: user.student_identifier || 'Not assigned',
    department: user.department_name || 'Not assigned',
    email: user.email || 'Not available',
    role: user.role || 'Student',
    joinedDate: formatJoinedDate(user.created_at),
  };
}

export function buildFacultyProfileData(user) {
  if (!user) return null;
  return {
    fullName: user.full_name || 'Not available',
    userId: user.id ? `ID-${user.id}` : 'Not available',
    department: user.department_name || 'Not assigned',
    email: user.email || 'Not available',
    role: user.role || 'Staff',
    joinedDate: formatJoinedDate(user.created_at),
  };
}

export function mapHodComplaintRow(row) {
  if (!row) return null;
  const rawStatus = (row.status || 'submitted').toLowerCase();
  const rawSev = (row.severity || row.priority_level || 'medium').toLowerCase();
  let priority = 'Medium';
  if (rawSev === 'low') priority = 'Low';
  else if (rawSev === 'high' || rawSev === 'critical' || rawSev === 'urgent') priority = 'High';

  const isConfidential = Boolean(row.is_confidential ?? row.isConfidential);
  const identityMasked = Boolean(row.reporter_identity_masked) || (
    isConfidential &&
    String(row.student_name || '').toLowerCase().includes('confidential')
  );

  return {
    numericId: row.id,
    id: row.complaint_code || (row.id ? `CLR-${String(row.id).padStart(4, '0')}` : 'CLR-0000'),
    title: row.title || 'Untitled Complaint',
    submittedBy: identityMasked ? 'Confidential Reporter' : (row.student_name || row.student_identifier || 'Registered Student'),
    student: identityMasked ? 'Confidential Reporter' : (row.student_name || row.student_identifier || 'Registered Student'),
    usn: identityMasked ? 'Confidential' : (row.student_identifier || '—'),
    isConfidential,
    is_confidential: isConfidential,
    reporterIdentityMasked: identityMasked,
    category: row.category_name || 'General',
    priority,
    date: formatDisplayDate(row.created_at),
    rawStatus,
    status: ADMIN_STATUS_LABELS[rawStatus] || row.status || 'Submitted',
    assignedTo: row.current_assigned_staff_name || 'Not Assigned',
    description: row.description || '',
    location: row.location || 'Not specified',
    department: row.department_name || '',
    department_id: row.department_id || null,
    history: Array.isArray(row.status_history) ? row.status_history : [],
  };
}

function normalizeHodDeptLabel(value = '') {
  const normalized = String(value).toLowerCase().replace(/[^a-z]/g, '');
  if (!normalized) return '';
  if (normalized.includes('cse') || normalized.includes('computerscience')) return 'CSE';
  if (normalized.includes('ece') || normalized.includes('electronics')) return 'ECE';
  if (normalized.includes('ise') || normalized.includes('informationscience')) return 'ISE';
  if (normalized.includes('eee') || normalized.includes('electrical')) return 'EEE';
  if (normalized === 'me' || normalized.includes('mechanical')) return 'ME';
  return normalized.toUpperCase();
}

export function filterHodPendingQueue(complaints = [], { user = null, hodDepartmentCode = '' } = {}) {
  const userDeptId = user?.department_id ? Number(user.department_id) : null;
  const currentHodDept = normalizeHodDeptLabel(hodDepartmentCode || user?.department_name || user?.department_code || '');

  return (Array.isArray(complaints) ? complaints : [])
    .filter((complaint) => {
      if (!complaint) return false;
      const rawStatus = String(complaint.rawStatus || complaint.status || '').trim().toLowerCase();
      const displayStatus = String(complaint.status || '').trim();
      const isAwaitingHod =
        rawStatus === 'admin_verified' ||
        rawStatus === 'reopened' ||
        rawStatus === 'management_clarification' ||
        rawStatus === 'management_approved' ||
        displayStatus === 'Pending HOD Verification';
      if (!isAwaitingHod) return false;

      const compDeptId = complaint.department_id ? Number(complaint.department_id) : null;
      if (userDeptId && compDeptId) {
        return compDeptId === userDeptId;
      }

      const compDeptLabel = normalizeHodDeptLabel(
        complaint.department || complaint.departmentName || complaint.department_name || complaint.submitterDepartment || ''
      );
      if (!compDeptLabel || ['NOTSPECIFIED', 'UNKNOWN', 'OTHER', 'NOTASSIGNEDYET'].includes(compDeptLabel)) {
        return false;
      }
      return Boolean(currentHodDept) && compDeptLabel === currentHodDept;
    })
    .map((complaint) => ({
      ...complaint,
      submittedBy: complaint.student || complaint.submitterName || complaint.submittedBy || 'Unknown',
      adminRemarks:
        complaint.admin_verification_remarks ||
        complaint.remarks ||
        complaint.adminRemarks ||
        'Faculty Admin verified and forwarded this complaint for HOD review.',
      isSample: false,
    }));
}
