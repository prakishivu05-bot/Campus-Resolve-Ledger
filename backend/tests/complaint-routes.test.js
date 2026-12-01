import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';

describe('Complaint API Routes & Authorization Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;

  before(async () => {
    process.env.JWT_SECRET = 'secure_test_key_for_complaint_route_tests_32chars!';

    // Mock pool.query to simulate authentication lookup without opening a live MySQL connection
    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) {
        return [
          [
            {
              id: 1,
              full_name: 'Test Administrator',
              email: 'admin@campus.edu',
              is_active: 1,
              student_identifier: null,
              department_id: null,
              role: 'Administrator',
              department_name: null
            }
          ]
        ];
      }
      return [[]];
    };

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    pool.query = originalPoolQuery;
    await new Promise((resolve) => server.close(resolve));
  });

  test('POST /api/complaints without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Water leak',
        description: 'Water leak on ground floor',
        category_id: 1,
        location: 'Ground Floor'
      })
    });

    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('GET /api/complaints without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/complaints`);
    assert.equal(res.status, 401);
  });

  test('GET /api/complaints/:id with invalid ID parameter returns 400 Bad Request', async () => {
    // Generate valid token for auth
    const token = signToken({ userId: 1, roleName: 'Administrator' });

    const res = await fetch(`${baseUrl}/api/complaints/invalid-id`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.match(data.message, /Invalid complaint ID parameter/);
  });
});
