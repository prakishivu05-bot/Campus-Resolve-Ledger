import { ApiError } from '../../utils/errors.js';

/**
 * Centralized Groq Chat Completions REST Provider.
 * Supports one or multiple Groq API keys with bounded key rotation on rate-limit/transient failures.
 * Uses server-side keys only; never exposes API keys in logs, errors, or responses.
 */
export class GroqProvider {
  constructor({
    apiKey = '',
    apiKeys = [],
    model = 'llama-3.3-70b-versatile',
    endpoint = 'https://api.groq.com/openai/v1/chat/completions',
    fetchImpl = fetch
  } = {}) {
    this.name = 'groq';
    const merged = [];
    for (const candidate of [apiKey, ...(Array.isArray(apiKeys) ? apiKeys : [])]) {
      const cleaned = String(candidate || '').trim();
      if (cleaned && !merged.includes(cleaned)) {
        merged.push(cleaned);
      }
    }
    this.apiKeys = merged;
    this.apiKey = merged[0] || '';
    this.model = String(model || 'llama-3.3-70b-versatile').trim();
    this.endpoint = endpoint;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return this.apiKeys.length > 0;
  }

  async _generateWithKey(key, {
    prompt,
    systemInstruction,
    history = [],
    maxOutputTokens = 1024,
    jsonSchema = null,
    timeoutMs = 15000
  }) {
    const messages = [];
    if (systemInstruction) {
      const schemaHint = jsonSchema
        ? `\n\nRespond ONLY with valid JSON matching this schema:\n${JSON.stringify(jsonSchema)}`
        : '';
      messages.push({ role: 'system', content: `${systemInstruction}${schemaHint}` });
    }

    if (Array.isArray(history)) {
      for (const turn of history) {
        if (
          turn &&
          (turn.role === 'user' || turn.role === 'assistant') &&
          typeof turn.content === 'string' &&
          turn.content.trim()
        ) {
          messages.push({ role: turn.role, content: turn.content.trim() });
        }
      }
    }

    messages.push({ role: 'user', content: prompt });

    const body = {
      model: this.model,
      messages,
      max_tokens: maxOutputTokens,
      temperature: jsonSchema ? 0.1 : 0.3
    };

    if (jsonSchema) {
      body.response_format = { type: 'json_object' };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        if (response.status === 429) {
          throw new ApiError(429, 'Resolve AI rate limit or quota exceeded. Please try again shortly.');
        }
        if (response.status === 401 || response.status === 403) {
          throw new ApiError(503, 'Resolve AI provider authentication failed. Check server configuration.');
        }
        throw new ApiError(502, `Resolve AI provider returned upstream error (${response.status}).`);
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        throw new ApiError(502, 'Resolve AI provider returned an empty or malformed response.');
      }

      return {
        text: text.trim(),
        provider: this.name,
        model: data?.model || this.model,
        usage: {
          inputTokens: Number(data?.usage?.prompt_tokens || 0),
          outputTokens: Number(data?.usage?.completion_tokens || 0),
          totalTokens: Number(data?.usage?.total_tokens || 0)
        }
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err?.name === 'AbortError') {
        throw new ApiError(504, 'Resolve AI provider request timed out.');
      }
      throw new ApiError(502, 'Unable to reach Resolve AI provider.');
    } finally {
      clearTimeout(timer);
    }
  }

  async generate(request) {
    if (!this.isConfigured()) {
      throw new ApiError(503, 'Resolve AI Groq provider is not configured.');
    }

    let lastError = null;
    for (let i = 0; i < this.apiKeys.length; i += 1) {
      try {
        return await this._generateWithKey(this.apiKeys[i], request);
      } catch (err) {
        lastError = err;
        // Rotate to next key on rate limit (429), auth failure (503), or upstream/timeout (502/504)
        // Each key is tried at most once per request; never endlessly retry invalid keys.
        const hasNextKey = i < this.apiKeys.length - 1;
        const canRotate = err instanceof ApiError && [429, 502, 503, 504].includes(err.status);
        if (!hasNextKey || !canRotate) {
          throw err;
        }
      }
    }

    throw lastError;
  }
}
