import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const isolatedUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crl-res-routes-'));
process.env.RESOLUTION_UPLOAD_DIR = isolatedUploadDir;

const { default: app } = await import('../src/app.js');
const { default: pool } = await import('../src/config/database.js');
const { signToken } = await import('../src/utils/jwt.js');
const { RESOLUTION_UPLOAD_DIR } = await import('../src/middleware/upload.js');

describe('Task 8.2A — Resolution API Routes Integration Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;
  const originalPoolGetConnection = pool.getConnection;

  const mockUsers = {
    10: { id: 10, full_name: 'Staff Alice', role: 'Staff', is_active: 1, department_id: 2 },
    20: { id: 20, full_name: 'HOD Bob', role: 'Department Head', is_active: 1, department_id: 2 },
    50: { id: 50, full_name: 'Student Dave', role: 'Student', is_active: 1, department_id: 2 },
    1: { id: 1, full_name: 'Admin Carol', role: 'Administrator', is_active: 1, department_id: null }
  };

  before(async () => {
    process.env.JWT_SECRET = 'secure_test_key_for_resolution_route_tests_32chars!';

    // Mock pool.query for authenticate middleware so it does not open real DB connection handles
    pool.query = async (sql, params) => {
      if (sql.includes('FROM users u')) {
        const userId = params[0];
        const user = mockUsers[userId];
        if (user) {
          return [[user]];
        }
        return [[]];
      }
      return [[]];
    };

    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => pool.query(sql, params)
    });

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    delete process.env.RESOLUTION_UPLOAD_DIR;
    pool.query = originalPoolQuery;
    pool.getConnection = originalPoolGetConnection;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(isolatedUploadDir, { recursive: true, force: true });
  });

  test('POST /api/complaints/:id/resolutions without token returns 401 Unauthorized', async () => {
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        resolution_description: 'Replaced broken motor and restored operation.'
      })
    });

    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('POST /api/complaints/:id/resolutions with Student token returns 403 Forbidden', async () => {
    const studentToken = signToken({ userId: 50, roleName: 'Student' });
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${studentToken}`
      },
      body: JSON.stringify({
        resolution_description: 'Student attempting to submit resolution directly.'
      })
    });

    assert.equal(res.status, 403);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('Staff'));
  });

  test('POST /api/complaints/:id/resolutions with Department Head token returns 403 Forbidden', async () => {
    const hodToken = signToken({ userId: 20, roleName: 'Department Head' });
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hodToken}`
      },
      body: JSON.stringify({
        resolution_description: 'HOD attempting to submit resolution directly.'
      })
    });

    assert.equal(res.status, 403);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('Staff'));
  });

  test('POST /api/complaints/:id/resolutions with Administrator token returns 403 Forbidden', async () => {
    const adminToken = signToken({ userId: 1, roleName: 'Administrator' });
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`
      },
      body: JSON.stringify({
        resolution_description: 'Admin attempting to submit resolution directly.'
      })
    });

    assert.equal(res.status, 403);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('Staff'));
  });

  test('POST /api/complaints/:id/resolutions rejects executable files (.exe / .sh) via multipart upload', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });

    // Build multipart/form-data payload with a dangerous file
    const boundary = '----WebKitFormBoundaryTest123456';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      'Successfully replaced the faulty electrical breaker with a verified unit.',
      `--${boundary}`,
      'Content-Disposition: form-data; name="evidence"; filename="malicious.exe"',
      'Content-Type: application/x-msdownload',
      '',
      'MZfakeexecutablecontent...',
      `--${boundary}--`
    ].join('\r\n');

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('dangerous') || data.message.includes('Unsupported'));
  });

  test('POST /api/complaints/:id/resolutions rejects unexpected multipart file field name (Test 1)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundaryUnexpectedField';
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      'Successfully replaced the faulty electrical breaker with a verified unit.',
      `--${boundary}`,
      'Content-Disposition: form-data; name="unauthorized_file"; filename="photo.png"',
      'Content-Type: image/png',
      '',
      'fake-png-content',
      `--${boundary}--`
    ].join('\r\n');

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('Unexpected upload field') || data.message.includes('unauthorized_file'));
  });

  test('POST /api/complaints/:id/resolutions rejects 6 evidence files (exceeding limit of 5) (Test 2)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundarySixFiles';
    const parts = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      'Successfully replaced the faulty electrical breaker with a verified unit.'
    ];

    for (let i = 1; i <= 6; i++) {
      parts.push(`--${boundary}`);
      parts.push(`Content-Disposition: form-data; name="evidence"; filename="photo${i}.png"`);
      parts.push('Content-Type: image/png');
      parts.push('');
      parts.push(`image-content-${i}`);
    }
    parts.push(`--${boundary}--`);

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body: parts.join('\r\n')
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(
      data.message.includes('Exceeded maximum permitted file count') ||
      data.message.includes('Unexpected upload field') ||
      data.message.includes('Maximum 5 evidence files')
    );
  });

  test('POST /api/complaints/:id/resolutions rejects more than 10 text fields (Test 3)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundaryTooManyFields';
    const parts = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      'Successfully replaced the faulty electrical breaker with a verified unit.'
    ];

    for (let i = 1; i <= 12; i++) {
      parts.push(`--${boundary}`);
      parts.push(`Content-Disposition: form-data; name="extra_field_${i}"`);
      parts.push('');
      parts.push(`val_${i}`);
    }
    parts.push(`--${boundary}--`);

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body: parts.join('\r\n')
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('field count') || data.message.includes('Too many fields'));
  });

  test('POST /api/complaints/:id/resolutions rejects oversized text field (> 64 KB) (Test 4)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundaryOversizedField';
    const largeText = 'A'.repeat(65 * 1024); // 65 KB
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      largeText,
      `--${boundary}--`
    ].join('\r\n');

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
    assert.ok(data.message.includes('Field size') || data.message.includes('field value') || data.message.includes('too large'));
  });

  test('POST /api/complaints/:id/resolutions handles malformed multipart request without crashing (Test 5)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundaryMalformed';
    const malformedBody = `--${boundary}\r\nContent-Disposition: form-data; name=\r\n`;

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body: malformedBody
    });

    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.success, false);
  });

  test('POST /api/complaints/:id/resolutions cleans up partial uploads when multipart parsing fails (Test 12)', async () => {
    const staffToken = signToken({ userId: 10, roleName: 'Staff' });
    const boundary = '----WebKitFormBoundaryPartialCleanup';

    const beforeFiles = fs.readdirSync(RESOLUTION_UPLOAD_DIR);

    // Send 1 valid file followed by an unexpected field that triggers parsing failure
    const body = [
      `--${boundary}`,
      'Content-Disposition: form-data; name="resolution_description"',
      '',
      'Successfully replaced the faulty electrical breaker with a verified unit.',
      `--${boundary}`,
      'Content-Disposition: form-data; name="evidence"; filename="valid1.png"',
      'Content-Type: image/png',
      '',
      'PNG_MOCK_CONTENT',
      `--${boundary}`,
      'Content-Disposition: form-data; name="unauthorized_second_file"; filename="valid2.png"',
      'Content-Type: image/png',
      '',
      'PNG_MOCK_CONTENT_2',
      `--${boundary}--`
    ].join('\r\n');

    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${staffToken}`
      },
      body
    });

    assert.equal(res.status, 400);
    const afterFiles = fs.readdirSync(RESOLUTION_UPLOAD_DIR);
    // Verify no orphaned temporary files remained from this failed request
    const newFiles = afterFiles.filter((f) => !beforeFiles.includes(f));
    assert.deepEqual(newFiles, [], 'No new or orphaned temporary files should remain after failure');
  });
});
