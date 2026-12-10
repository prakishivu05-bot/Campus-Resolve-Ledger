/**
 * Notification Data Normalization Utility.
 *
 * Maps raw backend notification rows from MySQL into the unified shape required
 * by Student, Faculty, HOD, and Admin notification centers.
 */

export function normalizeNotification(item) {
  if (!item) return null;

  let formattedDate = 'Recent';
  let formattedTime = '';

  if (item.created_at) {
    try {
      const d = new Date(item.created_at);
      if (!isNaN(d.getTime())) {
        formattedDate = d.toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        });
        formattedTime = d.toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: true
        });
      }
    } catch {
      formattedDate = String(item.created_at);
    }
  }

  const rawType = (item.notification_type || '').toLowerCase();

  // Map backend notification_type to canonical UI type, category, and priority
  let type = 'system';
  let category = 'System Alerts';
  let priority = item.priority || item.payload?.priority || 'Medium';

  if (rawType.includes('resolution') || rawType.includes('accepted')) {
    type = rawType.includes('disputed') ? 'warning' : 'success';
    category = 'Resolutions';
    if (!item.priority && !item.payload?.priority) {
      priority = rawType.includes('disputed') ? 'High' : 'Medium';
    }
  } else if (rawType.includes('extension')) {
    type = rawType.includes('rejected') ? 'warning' : 'reminder';
    category = 'Extensions';
    if (!item.priority && !item.payload?.priority) {
      priority = rawType.includes('requested') ? 'High' : 'Medium';
    }
  } else if (rawType.includes('assign')) {
    type = 'assignment';
    category = 'Assignments';
    if (!item.priority && !item.payload?.priority) {
      priority = 'High';
    }
  } else if (rawType.includes('duplicate_review')) {
    type = 'progress';
    category = 'Complaints';
  } else if (rawType.includes('status')) {
    type = 'progress';
    category = 'Complaints';
  } else if (rawType.includes('submitted') || rawType.includes('complaint')) {
    type = 'submission';
    category = 'Complaints';
  } else if (rawType.includes('fulfilled') || rawType.includes('cancelled')) {
    type = rawType.includes('fulfilled') ? 'success' : 'warning';
    category = 'Commitments';
  }

  let tone = item.tone;
  if (!tone) {
    if (category === 'Resolutions') tone = 'green';
    else if (category === 'Assignments') tone = 'blue';
    else if (category === 'Complaints') tone = 'purple';
    else if (category === 'Extensions') tone = 'orange';
    else if (priority === 'High') tone = 'red';
    else tone = 'teal';
  }

  const complaintId = item.complaint_id || item.payload?.complaint_id || (item.entity_type === 'complaint' ? item.entity_id : null);
  const complaintCode = item.complaint_code || item.payload?.complaint_tracking_number || (complaintId ? `CLR-${String(complaintId).padStart(4, '0')}` : '');

  return {
    ...item,
    id: item.id,
    type,
    category,
    priority,
    tone,
    title: item.title || 'Notification',
    message: item.message || '',
    complaintId: complaintCode || complaintId || '',
    complaint_code: complaintCode,
    complaint_id: complaintId,
    commitment_id: item.commitment_id || item.payload?.commitment_id,
    date: formattedDate,
    time: formattedTime,
    read: Boolean(item.is_read),
    is_read: Boolean(item.is_read),
    read_at: item.read_at,
    created_at: item.created_at
  };
}
