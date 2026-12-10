/**
 * Resolve AI Configuration Loader
 * Validates feature flags, timeouts, retry caps, and token/input budgets.
 * API keys are read strictly on the backend and never exposed to clients or logs.
 */

function parseBoundedInt(raw, defaultValue, min, max, name) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return defaultValue;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`[AI Config Error] ${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function collectGroqKeys(env) {
  const keys = [];
  const addKey = (val) => {
    const cleaned = String(val || '').trim();
    if (cleaned && !keys.includes(cleaned)) {
      keys.push(cleaned);
    }
  };

  addKey(env.GROQ_API_KEY);
  if (env.GROQ_API_KEYS) {
    for (const part of String(env.GROQ_API_KEYS).split(',')) {
      addKey(part);
    }
  }
  for (let i = 1; i <= 5; i += 1) {
    addKey(env[`GROQ_API_KEY_${i}`]);
  }
  return keys;
}

export function loadAiConfig(env = process.env) {
  const enabled = String(env.AI_ENABLED || 'false').trim().toLowerCase() === 'true';
  const primaryProvider = String(env.AI_PRIMARY_PROVIDER || 'groq').trim().toLowerCase();
  const enableFallback = String(env.AI_ENABLE_FALLBACK || 'false').trim().toLowerCase() === 'true';
  const fallbackProvider = enableFallback
    ? String(env.AI_FALLBACK_PROVIDER || '').trim().toLowerCase()
    : '';
  const groqApiKeys = collectGroqKeys(env);

  return {
    enabled,
    primaryProvider,
    enableFallback,
    fallbackProvider,
    groqApiKey: groqApiKeys[0] || '',
    groqApiKeys,
    groqModel: String(env.GROQ_MODEL || 'llama-3.3-70b-versatile').trim(),
    geminiApiKey: String(env.GEMINI_API_KEY || '').trim(),
    geminiModel: String(env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
    openaiApiKey: String(env.OPENAI_API_KEY || '').trim(),
    openaiModel: String(env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
    timeoutMs: parseBoundedInt(env.AI_TIMEOUT_MS, 15000, 1000, 60000, 'AI_TIMEOUT_MS'),
    maxRetries: parseBoundedInt(env.AI_MAX_RETRIES, 1, 0, 2, 'AI_MAX_RETRIES'),
    maxInputChars: parseBoundedInt(env.AI_MAX_INPUT_CHARS, 4000, 100, 20000, 'AI_MAX_INPUT_CHARS'),
    maxOutputTokens: parseBoundedInt(env.AI_MAX_OUTPUT_TOKENS, 1024, 64, 4096, 'AI_MAX_OUTPUT_TOKENS'),
    rateLimitWindowMs: parseBoundedInt(env.AI_RATE_LIMIT_WINDOW_MS, 60000, 1000, 3600000, 'AI_RATE_LIMIT_WINDOW_MS'),
    rateLimitMax: parseBoundedInt(env.AI_RATE_LIMIT_MAX, 20, 1, 500, 'AI_RATE_LIMIT_MAX'),
    allowExternalEvidenceTransmission:
      String(env.AI_ALLOW_EXTERNAL_EVIDENCE || 'false').trim().toLowerCase() === 'true',
    evidenceMaxFiles: parseBoundedInt(env.AI_EVIDENCE_MAX_FILES, 5, 1, 10, 'AI_EVIDENCE_MAX_FILES'),
    evidenceMaxFileBytes: parseBoundedInt(
      env.AI_EVIDENCE_MAX_FILE_BYTES,
      10 * 1024 * 1024,
      1024,
      25 * 1024 * 1024,
      'AI_EVIDENCE_MAX_FILE_BYTES'
    )
  };
}
