import api from './api.js';

function requireId(value, label = 'ID') {
  const num = Number(value);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`Valid numeric ${label} is required.`);
  }
  return num;
}

export function formatLifecycleError(err) {
  const status = err?.status;
  if (status === 401) return 'Authentication required. Please sign in again.';
  if (status === 403) return err?.message || 'You are not authorized for this lifecycle action.';
  if (status === 404) return err?.message || 'Complaint or resolution record was not found.';
  if (status === 409) return err?.message || 'Conflict: complaint state has changed or confirmation already submitted.';
  if (status === 422) return err?.message || 'Validation error: unable to process lifecycle request.';
  if (status === 503) {
    return err?.message || 'Enhanced verification and dual-confirmation lifecycle is not enabled yet (Migration 005 pending).';
  }
  if (status === 400) return err?.message || 'Invalid lifecycle request.';
  return err?.message || 'Unable to reach lifecycle service. Please try again.';
}

export function isLifecycleUnavailableError(err) {
  return err?.status === 503;
}

export async function adminVerifyComplaint(complaintId, { decision, remarks = '', expectedStatus } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const payload = { decision, remarks: String(remarks || '').trim() };
  if (expectedStatus) payload.expectedStatus = expectedStatus;
  const res = await api.post(`/lifecycle/complaints/${id}/admin-verify`, payload);
  return res?.data || res;
}

export async function hodVerifyComplaint(complaintId, { decision, remarks = '', expectedStatus } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const payload = { decision, remarks: String(remarks || '').trim() };
  if (expectedStatus) payload.expectedStatus = expectedStatus;
  const res = await api.post(`/lifecycle/complaints/${id}/hod-verify`, payload);
  return res?.data || res;
}

export async function assignLifecycleComplaint(complaintId, { assigned_to, remarks = '', expectedStatus } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const payload = { assigned_to: requireId(assigned_to, 'staff ID'), remarks: String(remarks || '').trim() };
  if (expectedStatus) payload.expectedStatus = expectedStatus;
  const res = await api.post(`/lifecycle/complaints/${id}/assign`, payload);
  return res?.data || res;
}

export async function startLifecycleInvestigation(complaintId, { remarks = '', expectedStatus } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const payload = { remarks: String(remarks || '').trim() };
  if (expectedStatus) payload.expectedStatus = expectedStatus;
  const res = await api.post(`/lifecycle/complaints/${id}/investigate`, payload);
  return res?.data || res;
}

export async function submitLifecycleResolution(
  complaintId,
  { resolution_description, commitment_id = null, files = [] } = {}
) {
  const id = requireId(complaintId, 'complaint ID');
  const trimmedDesc = String(resolution_description || '').trim();
  const normalizedCommitment = commitment_id ? Number(commitment_id) : null;
  const uploadList = Array.isArray(files) ? files : [];

  let body;
  if (uploadList.length > 0 && typeof FormData !== 'undefined') {
    const fd = new FormData();
    fd.append('resolution_description', trimmedDesc);
    if (normalizedCommitment) {
      fd.append('commitment_id', String(normalizedCommitment));
    }
    uploadList.forEach((file) => {
      fd.append('evidence', file);
    });
    body = fd;
  } else {
    body = {
      resolution_description: trimmedDesc,
      commitment_id: normalizedCommitment
    };
  }

  const res = await api.post(`/lifecycle/complaints/${id}/resolutions`, body);
  return res?.data || res;
}

export async function confirmLifecycleResolution(resolutionId, { decision, remarks = '' } = {}) {
  const id = requireId(resolutionId, 'resolution ID');
  const payload = { decision, remarks: String(remarks || '').trim() };
  const res = await api.post(`/lifecycle/resolutions/${id}/confirm`, payload);
  return res?.data || res;
}

export async function getLifecycleProgress(complaintId) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.get(`/lifecycle/complaints/${id}/progress`);
  return res?.data || res;
}

// Task 71/72 — Six-Role Workflow & Privileged Approval APIs
export async function facultyAdminVerifyComplaint(
  complaintId,
  { decision, remarks = '', department_id = null, priority_level = null } = {}
) {
  const id = requireId(complaintId, 'complaint ID');
  const payload = { decision, remarks: String(remarks || '').trim() };
  if (department_id) payload.department_id = Number(department_id);
  if (priority_level) payload.priority_level = String(priority_level).toLowerCase();
  const res = await api.post(`/lifecycle/complaints/${id}/faculty-admin-verify`, payload);
  return res?.data || res;
}

export async function respondToClarification(complaintId, { response } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.post(`/lifecycle/complaints/${id}/clarification-response`, {
    response: String(response || '').trim()
  });
  return res?.data || res;
}

export async function hodRoutingDecision(complaintId, { route, remarks = '', support_details = '' } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.post(`/lifecycle/complaints/${id}/hod-decision`, {
    route,
    remarks: String(remarks || '').trim(),
    support_details: String(support_details || '').trim()
  });
  return res?.data || res;
}

export async function resubmitToManagement(complaintId, { response } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.post(`/lifecycle/complaints/${id}/management-resubmit`, {
    response: String(response || '').trim()
  });
  return res?.data || res;
}

export async function listManagementRequests() {
  const res = await api.get('/lifecycle/management/requests');
  return res?.data?.requests || [];
}

export async function decideManagementRequest(
  requestId,
  { decision, decision_notes = '', sanctioned_amount = null, sanctioned_resources = null, release_details = null } = {}
) {
  const id = requireId(requestId, 'management request ID');
  const res = await api.post(`/lifecycle/management/requests/${id}/decide`, {
    decision,
    decision_notes: String(decision_notes || '').trim(),
    sanctioned_amount: sanctioned_amount !== null && sanctioned_amount !== '' ? Number(sanctioned_amount) : null,
    sanctioned_resources: sanctioned_resources || null,
    release_details: release_details || null
  });
  return res?.data || res;
}

export async function addLifecycleProgressNote(complaintId, { note_text } = {}) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.post(`/lifecycle/complaints/${id}/progress-notes`, {
    note_text: String(note_text || '').trim()
  });
  return res?.data || res;
}

export async function confirmTwoPartyResolution(resolutionId, { decision, remarks = '' } = {}) {
  const id = requireId(resolutionId, 'resolution ID');
  const res = await api.post(`/lifecycle/resolutions/${id}/confirm-two-party`, {
    decision,
    remarks: String(remarks || '').trim()
  });
  return res?.data || res;
}

export async function getComplaintTimeline(complaintId) {
  const id = requireId(complaintId, 'complaint ID');
  const res = await api.get(`/lifecycle/complaints/${id}/timeline`);
  return res?.data || res;
}

export async function getPendingUserApprovals() {
  const res = await api.get('/users/pending-approvals');
  return res?.data?.users || [];
}

export async function approvePrivilegedUser(userId, remarks = '') {
  const id = requireId(userId, 'user ID');
  const res = await api.post(`/users/${id}/approve`, { remarks });
  return res?.data?.user || res?.data;
}

export async function rejectPrivilegedUser(userId, remarks) {
  const id = requireId(userId, 'user ID');
  const res = await api.post(`/users/${id}/reject`, { remarks: String(remarks || '').trim() });
  return res?.data?.user || res?.data;
}
