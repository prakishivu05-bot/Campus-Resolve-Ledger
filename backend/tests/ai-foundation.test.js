import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { loadAiConfig } from '../src/config/ai.config.js';
import { GeminiProvider } from '../src/services/ai/gemini.provider.js';
import { OpenAiProvider } from '../src/services/ai/openai.provider.js';
import { AiProviderAdapter } from '../src/services/ai/ai-provider.adapter.js';
import { AiService } from '../src/services/ai/ai.service.js';
import { createAiRouter } from '../src/routes/ai.routes.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';

describe('Task 38 — Backend AI Foundation & Provider Adapter (Mocked)', () => {
  const baseConfig = loadAiConfig({
    AI_ENABLED: 'true',
    AI_PRIMARY_PROVIDER: 'gemini',
    AI_ENABLE_FALLBACK: 'false',
    GEMINI_API_KEY: 'test-only-gemini-key-secret',
    GEMINI_MODEL: 'gemini-2.5-flash',
    AI_TIMEOUT_MS: '5000',
    AI_MAX_RETRIES: '1',
    AI_MAX_INPUT_CHARS: '200',
    AI_MAX_OUTPUT_TOKENS: '256',
    AI_RATE_LIMIT_WINDOW_MS: '60000',
    AI_RATE_LIMIT_MAX: '2'
  });

  test('returns 503 when AI_ENABLED is false', async () => {
    const disabledConfig = loadAiConfig({ AI_ENABLED: 'false' });
    const service = new AiService(disabledConfig);

    assert.equal(service.getStatus().enabled, false);
    await assert.rejects(
      () => service.generateAdvisory({ prompt: 'How do I submit a complaint?' }, { id: 1, role: 'Student' }),
      (err) => err.status === 503 && err.message.includes('disabled')
    );
  });

  test('returns 503 when primary provider API key is missing', async () => {
    const unconfigured = loadAiConfig({ AI_ENABLED: 'true', GEMINI_API_KEY: '' });
    const service = new AiService(unconfigured);

    await assert.rejects(
      () => service.generateAdvisory({ prompt: 'Hello' }, { id: 1, role: 'Student' }),
      (err) => err.status === 503 && err.message.includes('not configured')
    );
  });

  test('GeminiProvider sends key via header (not URL), wraps prompt, and logs privacy-safe metadata', async () => {
    let capturedUrl = '';
    let capturedHeaders = {};
    let capturedBody = null;
    const logs = [];

    const gemini = new GeminiProvider({
      apiKey: 'test-only-gemini-key-secret',
      model: 'gemini-2.5-flash',
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedHeaders = opts.headers;
        capturedBody = JSON.parse(opts.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: 'Advisory answer.' }] } }],
            usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20 }
          })
        };
      }
    });

    const adapter = new AiProviderAdapter(baseConfig, { primaryProvider: gemini });
    const service = new AiService(baseConfig, adapter, { info: (msg) => logs.push(msg) });

    const res = await service.generateAdvisory(
      { prompt: 'Explain complaint status' },
      { id: 10, role: 'Student' }
    );

    assert.equal(res.advisory, true);
    assert.equal(res.provider, 'gemini');
    assert.equal(res.text, 'Advisory answer.');
    assert.equal(res.usage.totalTokens, 20);
    assert.equal(capturedUrl.includes('test-only-gemini-key-secret'), false);
    assert.equal(capturedHeaders['x-goog-api-key'], 'test-only-gemini-key-secret');
    assert.ok(capturedBody.contents[0].parts[0].text.includes('<user_input>'));

    assert.equal(logs.length, 1);
    assert.equal(logs[0].includes('Explain complaint status'), false);
    assert.equal(logs[0].includes('Advisory answer.'), false);
    assert.equal(logs[0].includes('test-only-gemini-key-secret'), false);
    const parsedLog = JSON.parse(logs[0]);
    assert.equal(parsedLog.actorUserId, 10);
    assert.equal(parsedLog.totalTokens, 20);
  });

  test('validates structured JSON output with Zod and rejects malformed responses with 502', async () => {
    const validGemini = new GeminiProvider({
      apiKey: 'test-key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: JSON.stringify({ summary: 'Sum', advisory_note: 'Note' }) }] } }]
        })
      })
    });
    const serviceOk = new AiService(baseConfig, new AiProviderAdapter(baseConfig, { primaryProvider: validGemini }), { info: () => {} });
    const okRes = await serviceOk.generateAdvisory({ prompt: 'Summarize', structured: true }, { id: 1, role: 'Staff' });
    assert.deepEqual(okRes.structured, { summary: 'Sum', advisory_note: 'Note' });

    const badGemini = new GeminiProvider({
      apiKey: 'test-key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'not valid json' }] } }]
        })
      })
    });
    const serviceBad = new AiService(baseConfig, new AiProviderAdapter(baseConfig, { primaryProvider: badGemini }), { info: () => {} });
    await assert.rejects(
      () => serviceBad.generateAdvisory({ prompt: 'Summarize', structured: true }, { id: 1, role: 'Staff' }),
      (err) => err.status === 502
    );
  });

  test('handles AbortError timeout (504) and transient retry (503 -> 200)', async () => {
    const timeoutGemini = new GeminiProvider({
      apiKey: 'test-key',
      fetchImpl: async () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
    });
    const timeoutService = new AiService(baseConfig, new AiProviderAdapter(baseConfig, { primaryProvider: timeoutGemini }), { info: () => {} });
    await assert.rejects(
      () => timeoutService.generateAdvisory({ prompt: 'Hello' }, { id: 1, role: 'Student' }),
      (err) => err.status === 504
    );

    let attempts = 0;
    const flakyGemini = new GeminiProvider({
      apiKey: 'test-key',
      fetchImpl: async () => {
        attempts += 1;
        if (attempts === 1) return { ok: false, status: 503 };
        return {
          ok: true,
          status: 200,
          json: async () => ({ candidates: [{ content: { parts: [{ text: 'Recovered' }] } }] })
        };
      }
    });
    const retryService = new AiService(baseConfig, new AiProviderAdapter(baseConfig, { primaryProvider: flakyGemini }), { info: () => {} });
    const res = await retryService.generateAdvisory({ prompt: 'Retry test' }, { id: 1, role: 'Student' });
    assert.equal(attempts, 2);
    assert.equal(res.text, 'Recovered');
  });

  test('fallback provider is inactive unless explicitly enabled, and works when enabled', async () => {
    let fallbackCalled = 0;
    const failingPrimary = new GeminiProvider({
      apiKey: 'key-1',
      fetchImpl: async () => ({ ok: false, status: 502 })
    });
    const fallbackOpenAi = new OpenAiProvider({
      apiKey: 'key-2',
      fetchImpl: async () => {
        fallbackCalled += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: 'Fallback response' } }] })
        };
      }
    });

    const adapterNoFallback = new AiProviderAdapter(baseConfig, {
      primaryProvider: failingPrimary,
      fallbackProvider: fallbackOpenAi
    });
    await assert.rejects(() => adapterNoFallback.generate({ prompt: 'Hi' }), (err) => err.status === 502);
    assert.equal(fallbackCalled, 0);

    const fallbackEnabledCfg = loadAiConfig({
      ...baseConfig,
      AI_ENABLED: 'true',
      AI_ENABLE_FALLBACK: 'true',
      AI_FALLBACK_PROVIDER: 'openai',
      GEMINI_API_KEY: 'key-1',
      OPENAI_API_KEY: 'key-2'
    });
    const adapterWithFallback = new AiProviderAdapter(fallbackEnabledCfg, {
      primaryProvider: failingPrimary,
      fallbackProvider: fallbackOpenAi
    });
    const res = await adapterWithFallback.generate({ prompt: 'Hi' });
    assert.equal(fallbackCalled, 1);
    assert.equal(res.provider, 'openai');
    assert.equal(res.text, 'Fallback response');
  });

  test('enforces input character limit and Zod request validation', async () => {
    const service = new AiService(baseConfig);
    await assert.rejects(
      () => service.generateAdvisory({ prompt: 'x'.repeat(201) }, { id: 1, role: 'Student' }),
      (err) => err.status === 400 && err.message.includes('maximum')
    );
    await assert.rejects(
      () => service.generateAdvisory({ prompt: '', unexpectedField: true }, { id: 1, role: 'Student' }),
      (err) => err.name === 'ZodError'
    );
  });

  test('HTTP /api/ai routes enforce auth, rate limiting, and never expose API keys', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'ai_route_test_secret_key_at_least_32_chars!';
    pool.query = async () => [[{ id: 1, full_name: 'Test Student', email: 's@test.edu', is_active: 1, role: 'Student', department_id: 1, department_name: 'CSE' }]];

    const mockGemini = new GeminiProvider({
      apiKey: 'super-secret-gemini-key-never-leak',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: 'Safe reply' }] } }] })
      })
    });
    const testService = new AiService(baseConfig, new AiProviderAdapter(baseConfig, { primaryProvider: mockGemini }), { info: () => {} });

    const testApp = express();
    testApp.use(express.json());
    testApp.use('/api/ai', createAiRouter({ aiService: testService, aiConfig: baseConfig, skipRateLimitInTest: false }));
    testApp.use(errorHandler);

    const server = http.createServer(testApp);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const token = signToken({ userId: 1, roleName: 'Student' });

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/api/ai/status`);
      assert.equal(unauth.status, 401);

      const statusRes = await fetch(`http://127.0.0.1:${port}/api/ai/status`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(statusRes.status, 200);
      const statusText = await statusRes.text();
      assert.equal(statusText.includes('super-secret-gemini-key-never-leak'), false);

      // 2 allowed requests, 3rd hits rate limiter (429)
      const r1 = await fetch(`http://127.0.0.1:${port}/api/ai/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt: 'Test 1' })
      });
      assert.equal(r1.status, 200);

      const r2 = await fetch(`http://127.0.0.1:${port}/api/ai/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt: 'Test 2' })
      });
      assert.equal(r2.status, 200);

      const r3 = await fetch(`http://127.0.0.1:${port}/api/ai/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt: 'Test 3' })
      });
      assert.equal(r3.status, 429);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      pool.query = origQuery;
      process.env.JWT_SECRET = origSecret;
    }
  });
});
