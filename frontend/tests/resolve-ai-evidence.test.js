import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTokenProvider, ApiError } from '../src/utils/api.js';
import {
  analyzeComplaintEvidence,
  formatEvidenceAnalysisText,
  formatAiErrorMessage
} from '../src/utils/ai-api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('Task 64 — analyzeComplaintEvidence sends exact endpoint/payload and distinguishes Student vs Staff evidence', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  setTokenProvider(() => 'mock-jwt');

  globalThis.fetch = async (url, opts) => {
    calls.push({ url, method: opts.method, body: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({
        success: true,
        data: {
          abstained: false,
          summary: 'Shows water leak and repair PDF.',
          observed_details: ['Water near panel'],
          relevance: 'Matches Lab 4 complaint.',
          missing_information: ['Voltage test'],
          inconsistencies: [],
          limitations: ['Cannot verify timestamp'],
          confidence: { level: 'medium', explanation: 'Clear image' },
          human_review_required: true,
          disclaimer: 'Advisory only.',
          sources: {
            complaintEvidence: [{ id: 1, original_filename: 'leak.png' }],
            resolutionEvidence: [{ id: 2, original_filename: 'fix.pdf' }],
            skipped: [{ original_filename: 'corrupt.jpg', reason: 'invalid_signature_or_unsupported_format' }]
          }
        }
      })
    };
  };

  try {
    const data = await analyzeComplaintEvidence(400, {
      includeResolutionEvidence: true,
      externalTransmissionAuthorized: true
    });
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.endsWith('/ai/complaints/400/analyze-evidence'));
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(calls[0].body, {
      includeResolutionEvidence: true,
      externalTransmissionAuthorized: true
    });

    const formatted = formatEvidenceAnalysisText(data);
    assert.ok(formatted.includes('Summary: Shows water leak and repair PDF.'));
    assert.ok(formatted.includes('Student Complaint Evidence: 1, Staff Resolution Evidence: 1'));
    assert.ok(formatted.includes('Skipped/Partial: corrupt.jpg (invalid_signature_or_unsupported_format)'));
    assert.ok(formatted.includes('Confidence (medium): Clear image'));
    assert.ok(formatted.includes('Advisory: Advisory only.'));
  } finally {
    globalThis.fetch = originalFetch;
    setTokenProvider(null);
  }
});

test('Task 64 — formats abstention, AI-disabled (503), timeout (504), malformed (502), 403/404, and verifies no lifecycle mutation', async () => {
  const abstainedText = formatEvidenceAnalysisText({
    abstained: true,
    summary: 'External evidence transmission is disabled.',
    confidence: { level: 'low', explanation: 'Disabled by policy' },
    limitations: ['AI_ALLOW_EXTERNAL_EVIDENCE is false'],
    disclaimer: 'Advisory only.',
    sources: { complaintEvidence: [], resolutionEvidence: [], skipped: [] }
  });
  assert.ok(abstainedText.includes('Analysis Abstained: External evidence transmission is disabled.'));

  assert.ok(formatAiErrorMessage(new ApiError('Resolve AI is currently disabled.', 503)).includes('disabled'));
  assert.ok(formatAiErrorMessage(new ApiError('Timeout', 504)).includes('timed out'));
  assert.ok(formatAiErrorMessage(new ApiError('Malformed JSON', 502)).includes('Malformed JSON'));
  assert.ok(formatAiErrorMessage(new ApiError('Forbidden', 403)).includes('permission'));
  assert.ok(formatAiErrorMessage(new ApiError('Not found', 404)).includes('Not found'));

  const src = fs.readFileSync(path.resolve(__dirname, '../src/components/ai/ResolveAIAssistant.jsx'), 'utf8');
  assert.ok(src.includes('Analyze Evidence'));
  assert.ok(src.includes('if (loading || !complaintId) return;'));
  assert.equal(src.includes('/lifecycle/'), false); // AI component never invokes lifecycle mutation endpoints
});
