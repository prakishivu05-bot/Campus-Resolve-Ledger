import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.resolve(__dirname, '../src');

test('ResolveAIAssistant is integrated across all four role dashboards without exposing API keys', () => {
  for (const page of ['StudentDashboard.jsx', 'FacultyDashboard.jsx', 'HODDashboard.jsx', 'AdminDashboard.jsx']) {
    const content = fs.readFileSync(path.join(srcDir, 'pages', page), 'utf8');
    assert.ok(content.includes('ResolveAIAssistant'), `${page} must render ResolveAIAssistant`);
  }

  const aiComponent = fs.readFileSync(path.join(srcDir, 'components/ai/ResolveAIAssistant.jsx'), 'utf8');
  const aiApi = fs.readFileSync(path.join(srcDir, 'utils/ai-api.js'), 'utf8');
  assert.ok(aiApi.includes("'/ai/chat'"));
  assert.ok(aiApi.includes('AI-generated information. Please verify important decisions through the official CRL workflow.'));
  assert.equal(aiComponent.includes('GROQ_API_KEY'), false);
  assert.equal(aiComponent.includes('GEMINI_API_KEY'), false);
  assert.equal(aiComponent.includes('OPENAI_API_KEY'), false);
  assert.equal(aiComponent.includes('x-goog-api-key'), false);
});
