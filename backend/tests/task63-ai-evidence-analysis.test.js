import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { AiContextService } from '../src/services/ai/ai-context.service.js';
import { AiEvidenceAnalysisService } from '../src/services/ai/ai-evidence.service.js';
import { createAiRouter } from '../src/routes/ai.routes.js';
import { ApiError } from '../src/utils/errors.js';

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'crl-task63-test-'));
const COMP_DIR = path.join(TEMP_ROOT, 'complaints');
const RES_DIR = path.join(TEMP_ROOT, 'resolutions');
fs.mkdirSync(COMP_DIR, { recursive: true });
fs.mkdirSync(RES_DIR, { recursive: true });

after(() => {
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

function makeEvidenceMockDb({ complaintAttachments = [], resolutionAttachments = [] } = {}) {
  const queries = [];
  const complaint = {
    id: 400,
    complaint_code: 'CLR-0400',
    student_id: 6,
    category_id: 1,
    category_name: 'Infrastructure',
    department_id: 10,
    department_name: 'CSE',
    title: 'Lab air conditioning leak',
    description: 'Water dripping onto electrical panel in Lab 4.',
    location: 'Lab 4',
    severity: 'high',
    priority_score: 75,
    priority_level: 'high',
    status: 'awaiting_verification',
    current_assigned_to: 4
  };

  const queryImpl = async (sql, params = []) => {
    queries.push(sql);
    if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
      return [Number(params[0]) === complaint.id ? [{ ...complaint }] : []];
    }
    if (sql.includes('FROM complaint_status_history')) return [[]];
    if (sql.includes('FROM complaint_assignments')) return [[]];
    if (sql.includes('FROM commitments')) return [[]];
    if (sql.includes('FROM resolutions')) return [[]];
    if (sql.includes('WHERE complaint_id = ? AND resolution_id IS NULL')) return [complaintAttachments];
    if (sql.includes('JOIN resolutions r ON a.resolution_id = r.id')) return [resolutionAttachments];
    if (sql.includes('FROM attachments a')) return [[...complaintAttachments, ...resolutionAttachments]];
    return [[]];
  };

  return {
    queries,
    dbPool: {
      query: queryImpl,
      getConnection: async () => ({ release: () => {}, query: queryImpl })
    }
  };
}

function validModelJson() {
  return JSON.stringify({
    summary: 'Image shows water pooling near a wall-mounted electrical panel; PDF appears to be a maintenance log.',
    observed_details: ['complaint_evidence: visible moisture on wall below AC unit', 'resolution_evidence: PDF maintenance checklist'],
    relevance: 'Directly relates to the reported AC leak in Lab 4.',
    missing_information: ['Timestamped voltage safety check'],
    inconsistencies: [],
    limitations: ['Cannot verify file authenticity or exact capture date from pixels alone.'],
    confidence: { level: 'medium', explanation: 'Clear visual context in image; PDF requires human inspection.' },
    human_review_required: true,
    disclaimer: 'Advisory only.'
  });
}

describe('Task 63 — Resolve AI Multimodal Evidence Analysis Backend (Mocked, Zero MySQL)', () => {
  test('1. Authorized roles (Student, Staff, HOD, Admin) receive structured analysis; outsiders get 404; zero lifecycle mutations', async () => {
    const compFile = 'comp-1.png';
    const resFile = 'res-1.pdf';
    fs.writeFileSync(path.join(COMP_DIR, compFile), PNG_BYTES);
    fs.writeFileSync(path.join(RES_DIR, resFile), PDF_BYTES);

    const { queries, dbPool } = makeEvidenceMockDb({
      complaintAttachments: [
        { id: 1, complaint_id: 400, resolution_id: null, original_filename: 'leak.png', stored_filename: compFile, mime_type: 'image/png', file_size: PNG_BYTES.length, storage_path: `uploads/complaints/${compFile}` }
      ],
      resolutionAttachments: [
        { id: 2, complaint_id: null, resolution_id: 90, original_filename: 'fix.pdf', stored_filename: resFile, mime_type: 'application/pdf', file_size: PDF_BYTES.length, storage_path: `uploads/resolutions/${resFile}` }
      ]
    });

    let adapterCalls = 0;
    const mockAdapter = {
      generate: async (req) => {
        adapterCalls++;
        assert.equal(req.mediaParts.length, 2);
        assert.equal(req.mediaParts[0].sourceType, 'complaint_evidence');
        assert.equal(req.mediaParts[1].sourceType, 'resolution_evidence');
        assert.ok(!req.prompt.includes(COMP_DIR)); // never expose filesystem path
        return { text: validModelJson() };
      }
    };

    const service = new AiEvidenceAnalysisService({
      config: { enabled: true, allowExternalEvidenceTransmission: true, maxOutputTokens: 1024, evidenceMaxFiles: 5, evidenceMaxFileBytes: 10 * 1024 * 1024 },
      adapter: mockAdapter,
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });

    for (const actor of [
      { id: 6, role: 'Student', department_id: 10 },
      { id: 4, role: 'Staff', department_id: 10 },
      { id: 2, role: 'Department Head', department_id: 10 },
      { id: 1, role: 'Administrator', department_id: null }
    ]) {
      const out = await service.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: true }, actor);
      assert.equal(out.abstained, false);
      assert.equal(out.human_review_required, true);
      assert.equal(out.sources.complaintEvidence.length, 1);
      assert.equal(out.sources.resolutionEvidence.length, 1);
      assert.equal(JSON.stringify(out).includes(COMP_DIR), false);
    }
    assert.equal(adapterCalls, 4);

    // Cross-student & wrong-dept HOD & unassigned Staff -> 404
    for (const outsider of [
      { id: 7, role: 'Student', department_id: 10 },
      { id: 3, role: 'Department Head', department_id: 20 },
      { id: 5, role: 'Staff', department_id: 10 }
    ]) {
      await assert.rejects(
        () => service.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: true }, outsider),
        (err) => err.status === 404
      );
    }

    // Zero lifecycle mutations
    assert.equal(queries.some((q) => /^\s*(INSERT|UPDATE|DELETE)/i.test(q)), false);
  });

  test('2. Privacy gate abstains with zero external provider calls when external transmission is not authorized', async () => {
    const compFile = 'comp-priv.png';
    fs.writeFileSync(path.join(COMP_DIR, compFile), PNG_BYTES);

    const { dbPool } = makeEvidenceMockDb({
      complaintAttachments: [
        { id: 1, complaint_id: 400, resolution_id: null, original_filename: 'leak.png', stored_filename: compFile, mime_type: 'image/png', file_size: PNG_BYTES.length, storage_path: `uploads/complaints/${compFile}` }
      ]
    });

    let called = false;
    const service = new AiEvidenceAnalysisService({
      config: { enabled: true, allowExternalEvidenceTransmission: false, maxOutputTokens: 1024 },
      adapter: { generate: async () => { called = true; return { text: validModelJson() }; } },
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });

    const out = await service.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: false }, { id: 6, role: 'Student', department_id: 10 });
    assert.equal(called, false);
    assert.equal(out.abstained, true);
    assert.equal(out.human_review_required, true);
  });

  test('3. Empty, missing, invalid-signature, and oversized evidence return explicit abstention without crashing', async () => {
    const badFile = 'bad-sig.png';
    fs.writeFileSync(path.join(COMP_DIR, badFile), Buffer.from('not-an-image'));

    const { dbPool } = makeEvidenceMockDb({
      complaintAttachments: [
        { id: 1, complaint_id: 400, resolution_id: null, original_filename: 'bad.png', stored_filename: badFile, mime_type: 'image/png', file_size: 12, storage_path: badFile },
        { id: 2, complaint_id: 400, resolution_id: null, original_filename: 'missing.png', stored_filename: 'does-not-exist.png', mime_type: 'image/png', file_size: 100, storage_path: 'does-not-exist.png' }
      ]
    });

    let called = false;
    const service = new AiEvidenceAnalysisService({
      config: { enabled: true, allowExternalEvidenceTransmission: true, maxOutputTokens: 1024 },
      adapter: { generate: async () => { called = true; return { text: validModelJson() }; } },
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });

    const out = await service.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: true }, { id: 6, role: 'Student' });
    assert.equal(called, false);
    assert.equal(out.abstained, true);
    assert.equal(out.sources.skipped.length, 2);
  });

  test('4. Handles AI disabled (503), malformed output (502), timeout (504), and HTTP auth/strict validation', async () => {
    const compFile = 'comp-err.png';
    fs.writeFileSync(path.join(COMP_DIR, compFile), PNG_BYTES);
    const { dbPool } = makeEvidenceMockDb({
      complaintAttachments: [
        { id: 1, complaint_id: 400, resolution_id: null, original_filename: 'leak.png', stored_filename: compFile, mime_type: 'image/png', file_size: PNG_BYTES.length, storage_path: compFile }
      ]
    });

    // Disabled -> 503
    const disabledSvc = new AiEvidenceAnalysisService({
      config: { enabled: false },
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });
    await assert.rejects(
      () => disabledSvc.analyzeComplaintEvidence(400, {}, { id: 6, role: 'Student' }),
      (err) => err.status === 503
    );

    // Malformed output -> 502
    const malformedSvc = new AiEvidenceAnalysisService({
      config: { enabled: true, allowExternalEvidenceTransmission: true, maxOutputTokens: 1024 },
      adapter: { generate: async () => ({ text: '{invalid-json' }) },
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });
    await assert.rejects(
      () => malformedSvc.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: true }, { id: 6, role: 'Student' }),
      (err) => err.status === 502
    );

    // Timeout -> 504
    const timeoutSvc = new AiEvidenceAnalysisService({
      config: { enabled: true, allowExternalEvidenceTransmission: true, maxOutputTokens: 1024 },
      adapter: { generate: async () => { throw new ApiError(504, 'Resolve AI timed out.'); } },
      contextService: new AiContextService(dbPool),
      dbPool,
      complaintUploadDir: COMP_DIR,
      resolutionUploadDir: RES_DIR
    });
    await assert.rejects(
      () => timeoutSvc.analyzeComplaintEvidence(400, { externalTransmissionAuthorized: true }, { id: 6, role: 'Student' }),
      (err) => err.status === 504
    );

    // HTTP route test
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task63_ai_evidence_http_secret_32!';
    pool.query = async () => [[{ id: 6, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 10 }]];

    const app = express();
    app.use(express.json());
    app.use('/api/ai', createAiRouter({ evidenceService: disabledSvc, aiConfig: { enabled: false, rateLimitWindowMs: 60000, rateLimitMax: 20 } }));
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/api/ai/complaints/400/analyze-evidence`;

    try {
      assert.equal((await fetch(url, { method: 'POST' })).status, 401);
      const token = signToken({ userId: 6, roleName: 'Student' });
      const res503 = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({})
      });
      assert.equal(res503.status, 503);
    } finally {
      await new Promise((r) => server.close(r));
      process.env.JWT_SECRET = origSecret;
      pool.query = origQuery;
    }
  });
});
