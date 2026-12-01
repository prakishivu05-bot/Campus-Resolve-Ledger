/**
 * Complaint Data Normalization Utility.
 *
 * Maps raw backend complaint rows from MySQL into the unified shape required
 * by student dashboards, complaint cards, tables, and detail screens.
 */

export function normalizeComplaint(item) {
  if (!item) return null;
  const rawStatus = (item.status || 'submitted').toLowerCase();

  // Map backend status to canonical UI status
  let displayStatus = 'Pending';
  if (rawStatus === 'submitted' || rawStatus === 'under_review') {
    displayStatus = 'Pending';
  } else if (
    rawStatus === 'assigned' ||
    rawStatus === 'in_progress' ||
    rawStatus === 'awaiting_verification' ||
    rawStatus === 'reopened'
  ) {
    displayStatus = 'In Progress';
  } else if (rawStatus === 'resolved' || rawStatus === 'closed') {
    displayStatus = 'Resolved';
  } else if (rawStatus === 'rejected') {
    displayStatus = 'Rejected';
  }

  // Format creation timestamp to standard display date (e.g. 13 Nov 2026)
  let formattedDate = 'Not available';
  if (item.created_at) {
    try {
      const d = new Date(item.created_at);
      if (!isNaN(d.getTime())) {
        formattedDate = d.toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        });
      }
    } catch {
      formattedDate = String(item.created_at);
    }
  }

  // Normalize priority
  const rawSev = (item.severity || item.priority_level || 'medium').toLowerCase();
  let priority = 'Medium';
  if (rawSev === 'low') priority = 'Low';
  else if (rawSev === 'high' || rawSev === 'critical' || rawSev === 'urgent') priority = 'High';

  const complaintCode = item.complaint_code || (item.id ? `CLR-${String(item.id).padStart(4, '0')}` : 'CLR-0000');
  const categoryName = item.category_name || item.category || 'General';
  const departmentName = item.department_name || item.department || 'Not assigned yet';
  const assignedStaff = item.current_assigned_staff_name || departmentName;

  return {
    ...item,
    id: complaintCode,
    numericId: item.id,
    complaint_code: complaintCode,
    title: item.title || 'Untitled Complaint',
    description: item.description || '',
    category: categoryName,
    category_id: item.category_id,
    category_name: categoryName,
    department: departmentName,
    department_id: item.department_id,
    department_name: departmentName,
    location: item.location || 'Location not specified',
    priority,
    severity: item.severity || 'medium',
    status: displayStatus,
    rawStatus,
    date: formattedDate,
    submittedDate: formattedDate,
    assignedDepartment: departmentName,
    assignedTo: assignedStaff,
    assignedPerson: item.current_assigned_staff_name || 'Not assigned yet',
    deadline: 'Not assigned yet',
    history: item.history || [
      {
        action: 'Complaint Submitted',
        performedBy: item.student_identifier || 'Student',
        date: formattedDate
      }
    ]
  };
}
