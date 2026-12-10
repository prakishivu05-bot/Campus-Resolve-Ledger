import { ApiError } from '../../utils/errors.js';

/**
 * OpenAI REST Provider (Explicit-only fallback; never active unless AI_ENABLE_FALLBACK=true).
 */
export class OpenAiProvider {
  constructor({ apiKey, model = 'gpt-4o-mini', fetchImpl = fetch } = {}) {
    this.name = 'openai';
    this.apiKey = String(apiKey || '').trim();
    this.model = model;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return Boolean(this.apiKey);
  }

  async generate({ prompt, systemInstruction, maxOutputTokens = 1024, jsonSchema = null, timeoutMs = 15000 }) {
    if (!this.isConfigured()) {
      throw new ApiError(503, 'Resolve AI fallback provider is not configured.');
    }

    const messages = [];
    if (systemInstruction) {
      messages.push({ role: 'system', content: systemInstruction });
    }
    messages.push({ role: 'user', content: prompt });

    const body = {
      model: this.model,
      messages,
      max_tokens: maxOutputTokens,
      temperature: 0.2
    };

    if (jsonSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: {
          name: 'resolve_ai_response',
          strict: true,
          schema: jsonSchema
        }
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        if (response.status === 429) {
          throw new ApiError(429, 'AI fallback provider rate limit or quota exceeded.');
        }
        if (response.status === 401 || response.status === 403) {
          throw new ApiError(503, 'AI fallback provider authentication failed.');
        }
        throw new ApiError(502, `AI fallback provider returned upstream error (${response.status}).`);
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content;
      if (typeof text !== 'string' || !text.trim()) {
        throw new ApiError(502, 'AI fallback provider returned an empty or malformed response.');
      }

      return {
        text: text.trim(),
        provider: this.name,
        model: this.model,
        usage: {
          inputTokens: Number(data?.usage?.prompt_tokens || 0),
          outputTokens: Number(data?.usage?.completion_tokens || 0),
          totalTokens: Number(data?.usage?.total_tokens || 0)
        }
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err?.name === 'AbortError') {
        throw new ApiError(504, 'AI fallback provider request timed out.');
      }
      throw new ApiError(502, 'Unable to reach AI fallback provider.');
    } finally {
      clearTimeout(timer);
    }
  }
}
