import api from './api.js';

export const AI_DISCLAIMER =
  'AI-generated information. Please verify important decisions through the official CRL workflow.';

export async function getResolveAiStatus() {
  const res = await api.get('/ai/status');
  return res?.data || res;
}

export async function sendResolveAiChat(message, complaintId, history = []) {
  const trimmed = String(message || '').trim();
  if (!trimmed) {
    throw new Error('Please enter a question before sending.');
  }
  const payload = { message: trimmed };
  if (complaintId !== undefined && complaintId !== null && complaintId !== '') {
    payload.complaintId = complaintId;
  }
  if (Array.isArray(history) && history.length > 0) {
    payload.history = history
      .filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string' && h.content.trim())
      .slice(-10)
      .map((h) => ({ role: h.role, content: h.content.trim().slice(0, 4000) }));
  }
  const res = await api.post('/ai/chat', payload);
  return res?.data || res;
}

export async function classifyComplaintDraft(draft) {
  const res = await api.post('/ai/complaints/classify', draft);
  return res?.data || res;
}

export async function summarizeComplaint(complaintId) {
  if (complaintId === undefined || complaintId === null || complaintId === '') {
    throw new Error('Complaint ID is required for AI summary.');
  }
  const res = await api.post(`/ai/complaints/${complaintId}/summarize`, {});
  return res?.data || res;
}

export async function assistComplaintInvestigation(complaintId, payload = {}) {
  if (complaintId === undefined || complaintId === null || complaintId === '') {
    throw new Error('Complaint ID is required for investigation assistance.');
  }
  const res = await api.post(`/ai/complaints/${complaintId}/investigation-assist`, payload);
  return res?.data || res;
}

export async function getDeadlinesIntelligence() {
  const res = await api.post('/ai/deadlines-intelligence', {});
  return res?.data || res;
}

export async function getInstitutionalInsights() {
  const res = await api.post('/ai/institutional-insights', {});
  return res?.data || res;
}

export async function analyzeComplaintEvidence(
  complaintId,
  { includeResolutionEvidence = true, externalTransmissionAuthorized = false } = {}
) {
  if (complaintId === undefined || complaintId === null || complaintId === '') {
    throw new Error('Complaint ID is required to analyze evidence.');
  }
  const res = await api.post(`/ai/complaints/${complaintId}/analyze-evidence`, {
    includeResolutionEvidence: Boolean(includeResolutionEvidence),
    externalTransmissionAuthorized: Boolean(externalTransmissionAuthorized)
  });
  return res?.data || res;
}

export function formatEvidenceAnalysisText(analysis) {
  if (!analysis || typeof analysis !== 'object') {
    return 'Evidence analysis is unavailable.';
  }
  const lines = [];
  if (analysis.abstained) {
    lines.push(`Analysis Abstained: ${analysis.summary || 'Unable to analyze evidence.'}`);
  } else {
    lines.push(`Summary: ${analysis.summary}`);
    if (Array.isArray(analysis.observed_details) && analysis.observed_details.length > 0) {
      lines.push(`Observed Details: ${analysis.observed_details.join('; ')}`);
    }
    if (analysis.relevance) {
      lines.push(`Relevance: ${analysis.relevance}`);
    }
    if (Array.isArray(analysis.missing_information) && analysis.missing_information.length > 0) {
      lines.push(`Missing Information: ${analysis.missing_information.join('; ')}`);
    }
    if (Array.isArray(analysis.inconsistencies) && analysis.inconsistencies.length > 0) {
      lines.push(`Inconsistencies: ${analysis.inconsistencies.join('; ')}`);
    }
  }

  const compEv = analysis.sources?.complaintEvidence || [];
  const resEv = analysis.sources?.resolutionEvidence || [];
  const skipped = analysis.sources?.skipped || [];
  lines.push(
    `Sources — Student Complaint Evidence: ${compEv.length}, Staff Resolution Evidence: ${resEv.length}` +
      (skipped.length > 0 ? `, Skipped/Partial: ${skipped.map((s) => `${s.original_filename} (${s.reason})`).join(', ')}` : '')
  );

  if (analysis.confidence) {
    lines.push(`Confidence (${analysis.confidence.level}): ${analysis.confidence.explanation}`);
  }
  if (Array.isArray(analysis.limitations) && analysis.limitations.length > 0) {
    lines.push(`Limitations: ${analysis.limitations.join('; ')}`);
  }
  if (analysis.disclaimer) {
    lines.push(`Advisory: ${analysis.disclaimer}`);
  }
  return lines.join('\n');
}

export function formatAiErrorMessage(err) {
  const status = err?.status;
  if (status === 401) return 'Session expired. Please sign in again to use Resolve AI.';
  if (status === 403) return 'You do not have permission to access this AI context.';
  if (status === 404) return err?.message || 'Complaint or attachment was not found.';
  if (status === 429) return 'Too many AI requests. Please wait a moment and retry.';
  if (status === 502) return err?.message || 'Resolve AI returned an invalid or malformed response.';
  if (status === 503) return err?.message || 'Resolve AI is currently disabled or unavailable.';
  if (status === 504) return 'Resolve AI timed out. Please retry.';
  return err?.message || 'Unable to reach Resolve AI right now.';
}
