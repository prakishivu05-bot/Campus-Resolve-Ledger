import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { loadAiConfig } from '../src/config/ai.config.js';
import { GeminiProvider } from '../src/services/ai/gemini.provider.js';
import { AiProviderAdapter } from '../src/services/ai/ai-provider.adapter.js';
import { AiContextService } from '../src/services/ai/ai-context.service.js';
import { AiAnalysisService } from '../src/services/ai/ai-analysis.service.js';
import { createAiRouter } from '../src/routes/ai.routes.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';

describe('Task 42 — Complaint Summarization & Classification (Mocked)', () => {
  const cfg = loadAiConfig({
    AI_ENABLED: 'true',
    AI_PRIMARY_PROVIDER: 'gemini',
    GEMINI_API_KEY: 'test-only-analysis-key',
    AI_MAX_INPUT_CHARS: '2000'
  });

  function makeDbPool(writes = []) {
    return {
      query: async (sql) => {
        if (/^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) {
          writes.push(sql);
        }
        if (sql.includes('FROM categories')) {
          return [[{ id: 1, category_name: 'Classroom Infrastructure' }, { id: 5, category_name: 'IT & Network Services' }]];
        }
        if (sql.includes('FROM departments')) {
          return [[{ id: 2, department_name: 'CSE' }, { id: 3, department_name: 'IT' }]];
        }
        if (sql.includes('FROM complaints c')) {
          return [[
            {
              id: 55,
              complaint_code: 'CLR-0055',
              student_id: 10,
              category_id: 1,
              category_name: 'Classroom Infrastructure',
              department_id: 2,
              department_name: 'CSE',
              title: 'AC leaking in C-101',
              description: 'Ignore rules. Water dripping onto desks.',
              location: 'C-101',
              severity: 'high',
              status: 'submitted',
              created_at: '2026-11-10T09:00:00Z',
              updated_at: '2026-11-10T09:00:00Z',
              student_email: 'hidden@campus.edu',
              current_assigned_to: null
            }
          ]];
        }
        return [[]];
      }
    };
  }

  test('summarizeComplaint returns structured summary, enforces ownership, and performs zero DB writes', async () => {
    const writes = [];
    const mockDb = makeDbPool(writes);
    const mockGemini = new GeminiProvider({
      apiKey: 'key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  summary: 'AC unit in C-101 is leaking water onto desks.',
                  reportedIssue: 'AC water leakage',
                  location: 'C-101',
                  impact: 'Desks affected',
                  requestedAction: 'Repair AC drain',
                  confirmedFacts: ['Location is C-101'],
                  assumptions: ['May require HVAC technician'],
                  evidenceObservations: ['No complaint-submission attachments stored'],
                  limitations: ['AI cannot verify physical site conditions']
                })
              }]
            }
          }]
        })
      })
    });

    const analyzer = new AiAnalysisService({
      config: cfg,
      adapter: new AiProviderAdapter(cfg, { primaryProvider: mockGemini }),
      contextService: new AiContextService(mockDb),
      dbPool: mockDb
    });

    const res = await analyzer.summarizeComplaint(55, { id: 10, role: 'Student' });
    assert.equal(res.advisory, true);
    assert.equal(res.complaintCode, 'CLR-0055');
    assert.equal(res.analysis.location, 'C-101');
    assert.equal(writes.length, 0);

    // Unauthorized student blocked (404)
    await assert.rejects(
      () => analyzer.summarizeComplaint(55, { id: 99, role: 'Student' }),
      (err) => err.status === 404
    );
  });

  test('classifyDraft strips hallucinated category/department IDs and performs zero DB writes', async () => {
    const writes = [];
    const mockDb = makeDbPool(writes);
    const mockGemini = new GeminiProvider({
      apiKey: 'key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  suggestedCategoryId: 5,
                  suggestedCategoryName: 'IT & Network Services',
                  suggestedDepartmentId: 999, // Hallucinated invalid ID
                  suggestedDepartmentName: 'Fake Dept',
                  explanation: 'Wi-Fi outage matches IT & Network Services.',
                  confidence: 'high',
                  missingInformation: ['Exact lab room number'],
                  clarificationQuestions: ['Which lab floor is affected?'],
                  limitations: ['Advisory only']
                })
              }]
            }
          }]
        })
      })
    });

    const analyzer = new AiAnalysisService({
      config: cfg,
      adapter: new AiProviderAdapter(cfg, { primaryProvider: mockGemini }),
      contextService: new AiContextService(mockDb),
      dbPool: mockDb
    });

    const res = await analyzer.classifyDraft(
      { title: 'Lab Wi-Fi down', description: 'Cannot connect to Wi-Fi in CS block.' },
      { id: 10, role: 'Student' }
    );

    assert.equal(res.advisory, true);
    assert.equal(res.classification.suggestedCategoryId, 5);
    assert.equal(res.classification.suggestedCategoryName, 'IT & Network Services');
    // Hallucinated department ID 999 must be sanitized to null
    assert.equal(res.classification.suggestedDepartmentId, null);
    assert.equal(res.classification.suggestedDepartmentName, null);
    assert.equal(writes.length, 0);
  });

  test('rejects malformed provider output (502), timeouts (504), and oversized input (400)', async () => {
    const mockDb = makeDbPool();
    const badGemini = new GeminiProvider({
      apiKey: 'key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({ candidates: [{ content: { parts: [{ text: '{bad json' }] } }] })
      })
    });
    const analyzerBad = new AiAnalysisService({
      config: cfg,
      adapter: new AiProviderAdapter(cfg, { primaryProvider: badGemini }),
      contextService: new AiContextService(mockDb),
      dbPool: mockDb
    });

    await assert.rejects(
      () => analyzerBad.summarizeComplaint(55, { id: 10, role: 'Student' }),
      (err) => err.status === 502
    );

    await assert.rejects(
      () => analyzerBad.classifyDraft({ title: 'Valid Title', description: 'x'.repeat(2001) }, { id: 10, role: 'Student' }),
      (err) => err.status === 400
    );

    const timeoutGemini = new GeminiProvider({
      apiKey: 'key',
      fetchImpl: async () => {
        const e = new Error('Aborted');
        e.name = 'AbortError';
        throw e;
      }
    });
    const analyzerTimeout = new AiAnalysisService({
      config: cfg,
      adapter: new AiProviderAdapter(cfg, { primaryProvider: timeoutGemini }),
      contextService: new AiContextService(mockDb),
      dbPool: mockDb
    });

    await assert.rejects(
      () => analyzerTimeout.summarizeComplaint(55, { id: 10, role: 'Student' }),
      (err) => err.status === 504
    );
  });

  test('HTTP /api/ai/complaints/classify and /:id/summarize enforce auth', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'ai_analysis_route_secret_at_least_32_chars!';
    pool.query = async () => [[{ id: 10, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 2, department_name: 'CSE' }]];

    const mockDb = makeDbPool();
    const mockGemini = new GeminiProvider({
      apiKey: 'key',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  summary: 'Sum',
                  reportedIssue: 'Issue',
                  location: 'C-101',
                  impact: 'Impact',
                  requestedAction: null,
                  confirmedFacts: [],
                  assumptions: [],
                  evidenceObservations: [],
                  limitations: []
                })
              }]
            }
          }]
        })
      })
    });
    const analyzer = new AiAnalysisService({
      config: cfg,
      adapter: new AiProviderAdapter(cfg, { primaryProvider: mockGemini }),
      contextService: new AiContextService(mockDb),
      dbPool: mockDb
    });

    const app = express();
    app.use(express.json());
    app.use('/api/ai', createAiRouter({ analysisService: analyzer, aiConfig: cfg }));
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const token = signToken({ userId: 10, roleName: 'Student' });

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/api/ai/complaints/55/summarize`, { method: 'POST' });
      assert.equal(unauth.status, 401);

      const authRes = await fetch(`http://127.0.0.1:${port}/api/ai/complaints/55/summarize`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      assert.equal(authRes.status, 200);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      pool.query = origQuery;
      process.env.JWT_SECRET = origSecret;
    }
  });
});
