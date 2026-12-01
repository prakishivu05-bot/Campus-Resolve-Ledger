import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

describe('App & Security Pipeline Integration Tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    // Start temporary test server on random free port
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://localhost:${port}`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => {
      server.close(resolve);
    });
  });

  test('GET /api/health responds with 200 OK and healthy status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);

    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.status, 'healthy');
    assert.ok(data.timestamp);
  });

  test('GET /unknown-route returns 404 with structured error response', async () => {
    const res = await fetch(`${baseUrl}/api/non-existent-route`);
    assert.equal(res.status, 404);

    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Route not found/);
  });

  test('POST /api/auth/register with empty body returns 400 Bad Request with validation errors', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.equal(data.message, 'Validation failed.');
    assert.ok(Array.isArray(data.errors));
    assert.ok(data.errors.length > 0);
  });

  test('POST /api/auth/register with role field is rejected with 400 Bad Request', async () => {
    const res = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        full_name: 'Privilege Escalation Attempt',
        email: 'attacker@campus.edu',
        password: 'Password123!',
        student_identifier: '1MS21CS099',
        role: 'Administrator'
      })
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Validation failed/);
  });

  test('POST /api/auth/login with empty body returns 400 Bad Request', async () => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.equal(data.message, 'Validation failed.');
  });

  test('GET /api/auth/me without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/auth/me`);
    assert.equal(res.status, 401);

    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Authentication required/);
  });

  test('GET /api/auth/admin-check without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/auth/admin-check`);
    assert.equal(res.status, 401);

    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Authentication required/);
  });
});
