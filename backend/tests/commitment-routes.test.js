import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';

describe('Commitment API Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;

  before(async () => {
    process.env.JWT_SECRET = 'secure_test_key_for_commitment_route_tests_32chars!';
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    await new Promise((resolve) => server.close(resolve));
  });

  test('POST /api/complaints/:id/commitments without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/complaints/1/commitments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        required_action: 'Perform routine inspection',
        expected_outcome: 'Inspection report completed',
        deadline: new Date(Date.now() + 86400000).toISOString()
      })
    });

    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('GET /api/complaints/:id/commitments without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/complaints/1/commitments`);
    assert.equal(res.status, 401);
  });

  test('GET /api/commitments/:id without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/commitments/1`);
    assert.equal(res.status, 401);
  });

  test('PATCH /api/commitments/:id/status without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/commitments/1/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'fulfilled' })
    });

    assert.equal(res.status, 401);
  });
});
