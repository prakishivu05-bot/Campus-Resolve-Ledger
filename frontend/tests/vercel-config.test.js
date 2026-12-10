import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

test('vercel.json configures SPA fallback rewrite while preserving static assets', () => {
  const vercelPath = path.resolve(__dirname, '../vercel.json');
  const raw = fs.readFileSync(vercelPath, 'utf8');
  const config = JSON.parse(raw);

  assert.ok(Array.isArray(config.rewrites));
  assert.equal(config.rewrites.length, 1);

  const rule = config.rewrites[0];
  assert.equal(rule.destination, '/index.html');
  assert.ok(rule.source.includes('assets/'));
});
