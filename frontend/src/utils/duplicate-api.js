import api from './api.js';

export async function detectRelatedDraft({
  title = '',
  description = '',
  category_id = null,
  department_id = null,
  location = ''
} = {}) {
  const payload = {
    title: String(title || '').trim(),
    description: String(description || '').trim(),
    category_id: category_id ? Number(category_id) : null,
    department_id: department_id ? Number(department_id) : null,
    location: String(location || '').trim()
  };
  const res = await api.post('/complaints/detect-related', payload);
  return res?.data || res;
}

export async function getRelatedComplaints(complaintId) {
  const id = Number(complaintId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Valid numeric complaint ID is required.');
  }
  const res = await api.get(`/complaints/${id}/related`);
  return res?.data || res;
}

export async function recordDuplicateReview(
  complaintId,
  { potential_duplicate_id, decision, review_notes = '' } = {}
) {
  const id = Number(complaintId);
  const targetId = Number(potential_duplicate_id);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(targetId) || targetId <= 0) {
    throw new Error('Valid complaint IDs are required for duplicate review.');
  }
  const res = await api.post(`/complaints/${id}/duplicate-reviews`, {
    potential_duplicate_id: targetId,
    decision,
    review_notes: String(review_notes || '').trim()
  });
  return res?.data?.review || res?.data || res;
}

export async function getDuplicateReviewHistory(complaintId) {
  const id = Number(complaintId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Valid numeric complaint ID is required.');
  }
  const res = await api.get(`/complaints/${id}/duplicate-reviews/history`);
  return res?.data || res;
}

export function formatDuplicateNotice(result) {
  if (!result || result.outcome !== 'candidates_found' || !Array.isArray(result.candidates) || result.candidates.length === 0) {
    return null;
  }
  const hasLikely = result.candidates.some((c) => c.match_type === 'likely_duplicate');
  return (
    result.notice ||
    (hasLikely
      ? 'A potentially similar issue may already be under review. You can still submit your complaint.'
      : 'Related reports exist in this area. You can still submit your complaint.')
  );
}
