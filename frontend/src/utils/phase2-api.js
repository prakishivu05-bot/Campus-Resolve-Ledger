import api from './api.js';

export async function listExternalDepartments(includeInactive = false) {
  const res = await api.get(`/phase2/external-departments?includeInactive=${includeInactive ? 'true' : 'false'}`);
  return res?.data?.departments || [];
}

export async function upsertExternalDepartment(payload) {
  const res = await api.post('/phase2/external-departments', payload);
  return res?.data?.department || null;
}

export async function listComplaintReferrals(complaintId) {
  const res = await api.get(`/phase2/complaints/${complaintId}/referrals`);
  return res?.data?.referrals || [];
}

export async function createComplaintReferral(complaintId, payload) {
  const res = await api.post(`/phase2/complaints/${complaintId}/referrals`, payload);
  return res?.data?.referral || null;
}

export async function updateComplaintReferral(referralId, payload) {
  const res = await api.patch(`/phase2/referrals/${referralId}`, payload);
  return res?.data?.referral || null;
}

export async function sendExternalReferralEmail(referralId, recipientEmail = null) {
  const res = await api.post(`/phase2/referrals/${referralId}/send-email`, {
    ...(recipientEmail ? { recipient_email: recipientEmail } : {}),
  });
  return res?.data?.delivery || null;
}

export async function reopenComplaintCycle(complaintId, reason) {
  const res = await api.post(`/phase2/complaints/${complaintId}/reopen`, { reason });
  return res?.data || res;
}

export async function submitFacultyReopenInspection(complaintId, payload) {
  const res = await api.post(`/phase2/complaints/${complaintId}/reopen/faculty-inspection`, payload);
  return res?.data || res;
}

export async function submitAdminDisputeDecision(complaintId, payload) {
  const res = await api.post(`/phase2/complaints/${complaintId}/reopen/admin-decision`, payload);
  return res?.data || res;
}

export async function listReopenCycles(complaintId) {
  const res = await api.get(`/phase2/complaints/${complaintId}/reopen-cycles`);
  return res?.data?.cycles || [];
}

export async function getComplaintJourney(complaintId) {
  const res = await api.get(`/phase2/complaints/${complaintId}/journey`);
  return res?.data || res;
}

export async function listComplaintClusters() {
  const res = await api.get('/phase2/clusters');
  return res?.data?.clusters || [];
}

export async function submitDelayJustification(complaintId, payload) {
  const res = await api.post(`/phase2/complaints/${complaintId}/delay-justification`, payload);
  return res?.data || res;
}

export async function listDelayJustifications(complaintId) {
  const res = await api.get(`/phase2/complaints/${complaintId}/delay-justifications`);
  return res?.data?.justifications || [];
}

export async function getUnifiedReport(params = {}) {
  const qs = new URLSearchParams();
  if (params.period) qs.set('period', params.period);
  if (params.date_from) qs.set('date_from', params.date_from);
  if (params.date_to) qs.set('date_to', params.date_to);
  if (params.department_id) qs.set('department_id', String(params.department_id));
  if (params.status && params.status !== 'All') qs.set('status', params.status);
  if (params.priority && params.priority !== 'All') qs.set('priority', params.priority);
  const res = await api.get(`/analytics/reports?${qs.toString()}`);
  return res?.data || res;
}

export async function downloadUnifiedCsvReport(params = {}) {
  const qs = new URLSearchParams();
  if (params.period) qs.set('period', params.period);
  if (params.date_from) qs.set('date_from', params.date_from);
  if (params.date_to) qs.set('date_to', params.date_to);
  if (params.department_id) qs.set('department_id', String(params.department_id));
  if (params.status && params.status !== 'All') qs.set('status', params.status);
  if (params.priority && params.priority !== 'All') qs.set('priority', params.priority);
  const blob = await api.getBlob(`/analytics/reports/export.csv?${qs.toString()}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `crl-report-${params.period || 'monthly'}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
