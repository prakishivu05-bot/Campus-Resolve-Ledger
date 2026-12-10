import { ApiError } from '../../utils/errors.js';

/**
 * Google Gemini REST Provider
 * Passes API key via x-goog-api-key header (never in URL query string).
 */
export class GeminiProvider {
  constructor({ apiKey, model = 'gemini-2.5-flash', fetchImpl = fetch } = {}) {
    this.name = 'gemini';
    this.apiKey = String(apiKey || '').trim();
    this.model = model;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return Boolean(this.apiKey);
  }

  async generate({ prompt, systemInstruction, maxOutputTokens = 1024, jsonSchema = null, timeoutMs = 15000 }) {
    if (!this.isConfigured()) {
      throw new ApiError(503, 'Resolve AI primary provider is not configured.');
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        maxOutputTokens,
        temperature: 0.2
      }
    };

    if (systemInstruction) {
      body.systemInstruction = { parts: [{ text: systemInstruction }] };
    }

    if (jsonSchema) {
      body.generationConfig.responseMimeType = 'application/json';
      body.generationConfig.responseSchema = jsonSchema;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        if (response.status === 429) {
          throw new ApiError(429, 'AI provider rate limit or quota exceeded. Please try again shortly.');
        }
        if (response.status === 401 || response.status === 403) {
          throw new ApiError(503, 'AI provider authentication failed.');
        }
        throw new ApiError(502, `AI provider returned upstream error (${response.status}).`);
      }

      const data = await response.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (typeof text !== 'string' || !text.trim()) {
        throw new ApiError(502, 'AI provider returned an empty or malformed response.');
      }

      return {
        text: text.trim(),
        provider: this.name,
        model: this.model,
        usage: {
          inputTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
          outputTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
          totalTokens: Number(data?.usageMetadata?.totalTokenCount || 0)
        }
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (err?.name === 'AbortError') {
        throw new ApiError(504, 'AI provider request timed out.');
      }
      throw new ApiError(502, 'Unable to reach AI provider.');
    } finally {
      clearTimeout(timer);
    }
  }
}
