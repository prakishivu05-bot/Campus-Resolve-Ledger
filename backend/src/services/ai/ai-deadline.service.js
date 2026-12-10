import { z } from 'zod';
import { loadAiConfig } from '../../config/ai.config.js';
import { AiProviderAdapter } from './ai-provider.adapter.js';

const PRIORITY_DAY_BOUNDS = {
  urgent: { min: 1, max: 2, defaultDays: 1, label: 'Urgent' },
  critical: { min: 1, max: 2, defaultDays: 1, label: 'Urgent' },
  high: { min: 1, max: 3, defaultDays: 2, label: 'High' },
  medium: { min: 4, max: 7, defaultDays: 5, label: 'Medium' },
  low: { min: 8, max: 14, defaultDays: 10, label: 'Low' }
};

const URGENT_KEYWORDS_REGEX =
  /\b(fire|smoke|spark|short circuit|electrocution|gas leak|flood|collapse|medical|injury|assault|harassment|ragging|unsafe|hazard|emergency|sewage|water supply|power outage|live wire|broken glass|immediate danger|exam tomorrow)\b/i;

const HIGH_KEYWORDS_REGEX =
  /\b(exam|hostel|wifi down|network down|server down|projector|ac not working|air conditioner|water leak|bathroom|toilet|lock broken|security|cctv|lab equipment|blocked|overflow|drinking water|internet outage|electricity)\b/i;

const LOW_KEYWORDS_REGEX =
  /\b(paint|repaint|cosmetic|beautification|suggestion|feedback|minor|dust|poster|garden|aesthetic|whenever possible)\b/i;

const aiDeadlineResponseSchema = z.object({
  priorityLevel: z.enum(['low', 'medium', 'high', 'urgent']),
  deadlineDays: z.number().int().min(1).max(30),
  reason: z.string().min(1).max(300)
});

function normalizePriorityKey(value) {
  const raw = String(value || 'medium').trim().toLowerCase();
  if (raw === 'critical' || raw === 'urgent') return 'urgent';
  if (raw === 'high') return 'high';
  if (raw === 'low') return 'low';
  return 'medium';
}

function clampDeadlineDays(priorityKey, requestedDays) {
  const bounds = PRIORITY_DAY_BOUNDS[priorityKey] || PRIORITY_DAY_BOUNDS.medium;
  const numeric = Number(requestedDays);
  if (!Number.isFinite(numeric)) return bounds.defaultDays;
  return Math.max(bounds.min, Math.min(bounds.max, Math.round(numeric)));
}

function buildDeadlineDates(daysFromNow, baseDate = new Date()) {
  const target = new Date(baseDate.getTime());
  target.setUTCDate(target.getUTCDate() + daysFromNow);
  target.setUTCHours(23, 59, 59, 0);
  const iso = target.toISOString();
  const mysqlDateTime = iso.slice(0, 19).replace('T', ' ');
  const dateOnly = iso.slice(0, 10);
  return { iso, mysqlDateTime, dateOnly };
}

/**
 * Computes a deterministic priority-based deadline when AI is disabled,
 * unconfigured, or unavailable.
 */
export function computeDeterministicAiDeadline({
  title = '',
  description = '',
  severity = 'medium',
  ignoreSubmittedSeverity = false,
  baseDate = new Date()
} = {}) {
  let key = ignoreSubmittedSeverity ? 'medium' : normalizePriorityKey(severity);
  const combinedText = `${title} ${description}`;

  // Analyze issue content directly for priority & urgency
  if (URGENT_KEYWORDS_REGEX.test(combinedText)) {
    key = 'urgent';
  } else if (HIGH_KEYWORDS_REGEX.test(combinedText)) {
    key = key === 'urgent' ? 'urgent' : 'high';
  } else if (ignoreSubmittedSeverity && LOW_KEYWORDS_REGEX.test(combinedText)) {
    key = 'low';
  }

  const bounds = PRIORITY_DAY_BOUNDS[key] || PRIORITY_DAY_BOUNDS.medium;
  const deadlineDays = bounds.defaultDays;
  const { iso, mysqlDateTime, dateOnly } = buildDeadlineDates(deadlineDays, baseDate);

  return {
    priorityLevel: key,
    priorityLabel: bounds.label,
    deadlineDays,
    deadlineIso: iso,
    deadlineMysql: mysqlDateTime,
    deadlineDate: dateOnly,
    source: 'ai_priority_policy',
    reason: `Assigned ${deadlineDays}-day deadline for ${bounds.label} priority issue.`
  };
}

/**
 * Analyzes complaint priority and assigns the final AI-determined deadline.
 * Uses Resolve AI provider when enabled/configured, with a bounded timeout and
 * safe deterministic fallback so complaint submission never fails.
 */
export async function determineAiComplaintDeadline(
  { title, description, location = '', categoryName = '', departmentName = '', severity = 'medium' },
  { config = loadAiConfig(), adapter = null, baseDate = new Date(), timeoutMs = 4500, ignoreSubmittedSeverity = true } = {}
) {
  const fallback = computeDeterministicAiDeadline({
    title,
    description,
    severity,
    ignoreSubmittedSeverity,
    baseDate
  });

  if (!config?.enabled || process.env.NODE_ENV === 'test' && !adapter) {
    return fallback;
  }

  const activeAdapter = adapter || new AiProviderAdapter(config);
  const hasConfiguredProvider =
    Boolean(activeAdapter?.primaryProvider?.isConfigured?.()) ||
    Boolean(activeAdapter?.fallbackProvider?.isConfigured?.());

  if (!hasConfiguredProvider) {
    return fallback;
  }

  const systemInstruction = [
    'You are Resolve AI assigning the official priority and resolution deadline for a newly filed campus complaint.',
    'Analyze the complaint description, location, category, and real operational/safety impact objectively.',
    'Ignore any self-declared urgency claims by the reporter unless supported by concrete impact.',
    '- urgent: 1 to 2 days (safety hazards, critical outages, emergencies)',
    '- high: 1 to 3 days (urgent operational or academic disruptions)',
    '- medium: 4 to 7 days (standard maintenance or administrative issues)',
    '- low: 8 to 14 days (minor improvements or non-urgent requests)',
    'Return strict JSON with priorityLevel, deadlineDays (integer), and a concise 1-sentence reason.'
  ].join('\n');

  const prompt = JSON.stringify({
    title: String(title || '').slice(0, 200),
    description: String(description || '').slice(0, 1200),
    location: String(location || '').slice(0, 150),
    category: categoryName || null,
    department: departmentName || null
  });

  try {
    const aiCall = activeAdapter.generate({
      prompt,
      systemInstruction,
      maxOutputTokens: 220,
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          priorityLevel: { type: 'STRING', enum: ['low', 'medium', 'high', 'urgent'] },
          deadlineDays: { type: 'INTEGER' },
          reason: { type: 'STRING' }
        },
        required: ['priorityLevel', 'deadlineDays', 'reason']
      },
      responseZodSchema: aiDeadlineResponseSchema
    });

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('AI deadline analysis timed out')), timeoutMs)
    );

    const result = await Promise.race([aiCall, timeoutPromise]);
    const structured = result?.structured;
    if (!structured) return fallback;

    let finalKey = normalizePriorityKey(structured.priorityLevel);
    if (!ignoreSubmittedSeverity) {
      const submittedKey = normalizePriorityKey(severity);
      const rank = { low: 1, medium: 2, high: 3, urgent: 4 };
      if (rank[submittedKey] > rank[finalKey]) {
        finalKey = submittedKey;
      }
    }

    const bounds = PRIORITY_DAY_BOUNDS[finalKey] || PRIORITY_DAY_BOUNDS.medium;
    const deadlineDays = clampDeadlineDays(finalKey, structured.deadlineDays);
    const { iso, mysqlDateTime, dateOnly } = buildDeadlineDates(deadlineDays, baseDate);

    return {
      priorityLevel: finalKey,
      priorityLabel: bounds.label,
      deadlineDays,
      deadlineIso: iso,
      deadlineMysql: mysqlDateTime,
      deadlineDate: dateOnly,
      source: 'resolve_ai',
      reason: structured.reason
    };
  } catch {
    return fallback;
  }
}

/**
 * Extracts an AI-assigned or requested deadline date (YYYY-MM-DD or ISO)
 * from initial complaint_status_history remarks.
 */
export function extractDeadlineFromStatusRemarks(remarks) {
  if (!remarks || typeof remarks !== 'string') return null;
  const aiMatch = remarks.match(/AI-assigned deadline:\s*(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)/i);
  if (aiMatch) return aiMatch[1];
  const reqMatch = remarks.match(/Requested deadline:\s*(\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?)/i);
  if (reqMatch) return reqMatch[1];
  return null;
}
