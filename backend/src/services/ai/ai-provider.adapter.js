import { ApiError } from '../../utils/errors.js';
import { GroqProvider } from './groq.provider.js';
import { GeminiProvider } from './gemini.provider.js';
import { OpenAiProvider } from './openai.provider.js';

const TRANSIENT_STATUSES = new Set([429, 502, 503, 504]);

/**
 * Server-side AI Provider Adapter.
 * Enforces AI_ENABLED flag, bounded retries, timeouts, explicit-only fallback,
 * and Zod validation of structured responses.
 */
export class AiProviderAdapter {
  constructor(config, { primaryProvider = null, fallbackProvider = null } = {}) {
    this.config = config;
    this.primaryProvider = primaryProvider || this._buildProvider(config.primaryProvider);
    this.fallbackProvider =
      fallbackProvider ||
      (config.enableFallback && config.fallbackProvider && config.fallbackProvider !== config.primaryProvider
        ? this._buildProvider(config.fallbackProvider)
        : null);
  }

  _buildProvider(name) {
    if (name === 'groq') {
      return new GroqProvider({
        apiKey: this.config.groqApiKey,
        apiKeys: this.config.groqApiKeys,
        model: this.config.groqModel
      });
    }
    if (name === 'gemini') {
      return new GeminiProvider({ apiKey: this.config.geminiApiKey, model: this.config.geminiModel });
    }
    if (name === 'openai') {
      return new OpenAiProvider({ apiKey: this.config.openaiApiKey, model: this.config.openaiModel });
    }
    return null;
  }

  async _invokeWithRetry(provider, request) {
    const maxAttempts = 1 + (this.config.maxRetries || 0);
    let lastError = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        return await provider.generate({
          ...request,
          timeoutMs: this.config.timeoutMs,
          maxOutputTokens: Math.min(request.maxOutputTokens || this.config.maxOutputTokens, this.config.maxOutputTokens)
        });
      } catch (err) {
        lastError = err;
        const isTransient = err instanceof ApiError && TRANSIENT_STATUSES.has(err.status);
        if (!isTransient || attempt >= maxAttempts) {
          throw err;
        }
      }
    }

    throw lastError;
  }

  async generate({ prompt, systemInstruction, history = [], maxOutputTokens, jsonSchema = null, responseZodSchema = null, mediaParts = null }) {
    if (!this.config.enabled) {
      throw new ApiError(503, 'Resolve AI is currently disabled.');
    }
    if (!this.primaryProvider || !this.primaryProvider.isConfigured()) {
      throw new ApiError(503, 'Resolve AI provider is not configured.');
    }

    let result;
    try {
      result = await this._invokeWithRetry(this.primaryProvider, {
        prompt,
        systemInstruction,
        history,
        maxOutputTokens,
        jsonSchema,
        ...(Array.isArray(mediaParts) && mediaParts.length > 0 ? { mediaParts } : {})
      });
    } catch (primaryErr) {
      if (this.config.enableFallback && this.fallbackProvider && this.fallbackProvider.isConfigured()) {
        result = await this._invokeWithRetry(this.fallbackProvider, {
          prompt,
          systemInstruction,
          history,
          maxOutputTokens,
          jsonSchema,
          ...(Array.isArray(mediaParts) && mediaParts.length > 0 ? { mediaParts } : {})
        });
      } else {
        throw primaryErr;
      }
    }

    if (responseZodSchema) {
      let parsedJson;
      try {
        const cleanedText = String(result.text || '')
          .replace(/^```(?:json)?\s*/i, '')
          .replace(/\s*```$/i, '')
          .trim();
        parsedJson = JSON.parse(cleanedText);
      } catch {
        throw new ApiError(502, 'AI provider returned invalid JSON output.');
      }

      const validated = responseZodSchema.safeParse(parsedJson);
      if (!validated.success) {
        throw new ApiError(502, 'AI provider output failed schema validation.');
      }
      return {
        ...result,
        structured: validated.data
      };
    }

    return result;
  }
}
