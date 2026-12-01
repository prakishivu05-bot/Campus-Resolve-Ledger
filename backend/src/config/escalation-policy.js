/**
 * Centralized Escalation & Reminder Policy Configuration
 * Validates numeric durations at startup so invalid values never silently
 * collapse to 0 or cause runaway immediate dispatches.
 */

function parsePositiveInt(envValue, defaultValue, name) {
  if (envValue === undefined || envValue === null || String(envValue).trim() === '') {
    return defaultValue;
  }
  const str = String(envValue).trim();
  if (!/^\d+$/.test(str)) {
    throw new Error(`[Policy Config Error] ${name} must be a positive integer, got '${envValue}'.`);
  }
  const parsed = Number(str);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`[Policy Config Error] ${name} must be >= 1, got '${envValue}'.`);
  }
  return parsed;
}

export function loadEscalationPolicy(env = process.env) {
  const intervalMs = parsePositiveInt(env.SCHEDULER_INTERVAL_MS, 60000, 'SCHEDULER_INTERVAL_MS');
  if (intervalMs < 1000) {
    throw new Error(`[Policy Config Error] SCHEDULER_INTERVAL_MS must be >= 1000 ms, got '${intervalMs}'.`);
  }

  return {
    SCHEDULER_INTERVAL_MS: intervalMs,
    REMINDER_DEADLINE_HOURS: parsePositiveInt(env.REMINDER_DEADLINE_HOURS, 24, 'REMINDER_DEADLINE_HOURS'),
    REMINDER_EXTENSION_HOURS: parsePositiveInt(env.REMINDER_EXTENSION_HOURS, 24, 'REMINDER_EXTENSION_HOURS'),
    REMINDER_VERIFICATION_HOURS: parsePositiveInt(env.REMINDER_VERIFICATION_HOURS, 48, 'REMINDER_VERIFICATION_HOURS'),
    ESCALATION_LEVEL2_HOURS: parsePositiveInt(env.ESCALATION_LEVEL2_HOURS, 24, 'ESCALATION_LEVEL2_HOURS'),
    DISABLE_SCHEDULER: String(env.DISABLE_SCHEDULER || 'false').toLowerCase() === 'true'
  };
}
