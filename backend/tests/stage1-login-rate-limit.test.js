import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('auth.routes.js configures loginLimiter with skipSuccessfulRequests: true', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../src/routes/auth.routes.js'), 'utf8');
  assert.ok(src.includes('skipSuccessfulRequests: true'));
  assert.ok(src.includes('15 * 60 * 1000'));
  assert.ok(src.includes('Too many login attempts from this IP. Please try again after 15 minutes.'));
});

test('loginLimiter with skipSuccessfulRequests allows >10 successful logins across roles while blocking >10 failed attempts with 429', async () => {
  const app = express();
  app.use(express.json());
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: true,
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: 'Too many login attempts from this IP. Please try again after 15 minutes.'
      });
    }
  });

  app.post('/api/auth/login', limiter, (req, res) => {
    if (req.body?.valid) {
      return res.status(200).json({ success: true });
    }
    return res.status(401).json({ success: false, message: 'Invalid email or password.' });
  });

  const { server, baseUrl } = await startServer(app);
  try {
    // 14 consecutive successful logins (simulating 6-role E2E switching on 127.0.0.1)
    for (let i = 0; i < 14; i += 1) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valid: true })
      });
      assert.equal(r.status, 200, `Successful login #${i + 1} must not be rate limited`);
    }

    // 10 failed logins -> 401; 11th failed login -> 429
    for (let i = 0; i < 10; i += 1) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ valid: false })
      });
      assert.equal(r.status, 401, `Failed login #${i + 1} should return 401`);
    }

    const locked = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ valid: false })
    });
    assert.equal(locked.status, 429);
    const body = await locked.json();
    assert.equal(body.message, 'Too many login attempts from this IP. Please try again after 15 minutes.');
  } finally {
    server.close();
  }
});
