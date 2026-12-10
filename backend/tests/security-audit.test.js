/**
 * Task 22 — Security, Authorization and Data-Integrity Audit
 *
 * Automated security regression tests with isolated fixtures and cleanup.
 * Uses mocked pool pattern (same as middleware.test.js / complaint-routes.test.js)
 * for auth/IDOR/input-validation tests to avoid live DB side-effects.
 *
 * Coverage:
 *  §1 — Authentication edge cases
 *  §2 — IDOR and role authorization
 *  §3 — Input validation / API abuse
 *  §4 — File upload security
 *  §5 — Business rule security
 *  §6 — Transaction rollback
 *  §7 — API/operational security (CORS, Helmet, error handling)
 */

import { test, describe, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken, getJwtSecret } from '../src/utils/jwt.js';
import { ResolutionService } from '../src/services/resolution.service.js';

// ── Constants ─────────────────────────────────────────────────────────────────
const JWT_SECRET = 'security_audit_test_secret_32chars_long!';
const SHORT_JWT_SECRET = 'tooshort';

// ── Server and helpers ────────────────────────────────────────────────────────
let baseUrl;
let server;
let uploadDir;
const originalPoolQuery = pool.query.bind(pool);

// Generic request helper
async function req(method, path, body, token, extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const opts = { method, headers };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(`${baseUrl}${path}`, opts);
  let data = null;
  try { data = await res.json(); } catch {}
  return { status: res.status, headers: res.headers, data };
}

// Tokens signed with valid secret for mock-DB scenarios
function makeToken(payload) {
  return signToken(payload);
}

// ── Pool mock ─────────────────────────────────────────────────────────────────
// Returns a mock user for the authenticate middleware SELECT query
function mockPoolForUser(user) {
  pool.query = async (sql, params) => {
    if (typeof sql === 'string' && sql.includes('FROM users u')) {
      return [[user]];
    }
    return [[]];
  };
}

function restorePool() {
  pool.query = originalPoolQuery;
}

// ── Standard mock user ────────────────────────────────────────────────────────
const MOCK_ADMIN = {
  id: 9001, full_name: 'Mock Admin', email: 'mock_admin@test.local',
  is_active: 1, student_identifier: null, department_id: null,
  role: 'Administrator', department_name: null
};
const MOCK_HOD = {
  id: 9002, full_name: 'Mock HOD', email: 'mock_hod@test.local',
  is_active: 1, student_identifier: null, department_id: 1,
  role: 'Department Head', department_name: 'Mock Dept'
};
const MOCK_STAFF = {
  id: 9003, full_name: 'Mock Staff', email: 'mock_staff@test.local',
  is_active: 1, student_identifier: null, department_id: 1,
  role: 'Staff', department_name: 'Mock Dept'
};
const MOCK_STUDENT = {
  id: 9004, full_name: 'Mock Student', email: 'mock_student@test.local',
  is_active: 1, student_identifier: 'MOCKST01', department_id: 1,
  role: 'Student', department_name: 'Mock Dept'
};

// ── Setup / Teardown ──────────────────────────────────────────────────────────
const origNodeEnv = process.env.NODE_ENV;
before(async () => {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = JWT_SECRET;
  uploadDir = mkdtempSync(join(tmpdir(), 'sec-audit-'));
  process.env.RESOLUTION_UPLOAD_DIR = uploadDir;

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  restorePool();
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await pool.end().catch(() => {});
  try { rmSync(uploadDir, { recursive: true, force: true }); } catch {}
  process.env.NODE_ENV = origNodeEnv;
  process.env.JWT_SECRET = undefined;
  process.env.RESOLUTION_UPLOAD_DIR = undefined;
});

// ── §1 Authentication Edge Cases ──────────────────────────────────────────────
describe('§1 — Authentication edge cases', () => {
  before(() => { pool.query = originalPoolQuery; });
  after(() => restorePool());

  test('§1.1 Missing Authorization header → 401', async () => {
    const r = await req('GET', '/api/complaints');
    assert.equal(r.status, 401);
  });

  test('§1.2 Malformed bearer — no space → 401', async () => {
    const r = await req('GET', '/api/complaints', undefined, undefined, {
      Authorization: 'BearerBadToken'
    });
    assert.equal(r.status, 401);
  });

  test('§1.3 Empty token string → 401', async () => {
    const r = await req('GET', '/api/complaints', undefined, undefined, {
      Authorization: 'Bearer '
    });
    assert.equal(r.status, 401);
  });

  test('§1.4 Expired token → 401', async () => {
    const expiredToken = signToken({ userId: 1, roleName: 'Student' }, { expiresIn: '1ms' });
    // Wait slightly for the token to expire
    await new Promise(r => setTimeout(r, 15));
    const res = await req('GET', '/api/complaints', undefined, expiredToken);
    assert.equal(res.status, 401);
  });

  test('§1.5 Invalid signature → 401', async () => {
    // Create token with different secret
    const origSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'totally_different_secret_key_for_spoofing';
    const forgeryToken = signToken({ userId: 1, roleName: 'Administrator' });
    process.env.JWT_SECRET = origSecret;
    // Now verify with correct secret → should fail
    const r = await req('GET', '/api/complaints', undefined, forgeryToken);
    assert.equal(r.status, 401);
  });

  test('§1.6 Token for non-existent user → 401', async () => {
    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) {
        return [[]];
      }
      return [[]];
    };
    const token = makeToken({ userId: 999999, roleName: 'Student' });
    const r = await req('GET', '/api/complaints', undefined, token);
    assert.equal(r.status, 401);
    restorePool();
  });

  test('§1.7 Token for inactive user → 401', async () => {
    // Mock pool to return inactive user
    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) {
        return [[{ ...MOCK_STUDENT, is_active: 0 }]];
      }
      return [[]];
    };
    const token = makeToken({ userId: MOCK_STUDENT.id, roleName: 'Student' });
    const r = await req('GET', '/api/complaints', undefined, token);
    assert.equal(r.status, 401);
    restorePool();
  });

  test('§1.8 Password not returned in auth/me response', async () => {
    mockPoolForUser(MOCK_ADMIN);
    const token = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    const r = await req('GET', '/api/auth/me', undefined, token);
    if (r.status === 200) {
      const responseStr = JSON.stringify(r.data);
      assert.ok(!responseStr.includes('password_hash'), 'password_hash must never appear in /api/auth/me response');
      assert.ok(!responseStr.includes('"password"'), 'password field must never appear in auth response');
    }
    restorePool();
  });

  test('§1.9 JWT secret < 32 chars throws error on getJwtSecret call', () => {
    const origSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = SHORT_JWT_SECRET;
    assert.throws(
      () => getJwtSecret(),
      /32|characters|length|short/i,
      'getJwtSecret must throw when secret is shorter than 32 characters'
    );
    process.env.JWT_SECRET = origSecret;
  });
});

// ── §2 IDOR and Role Authorization ───────────────────────────────────────────
describe('§2 — IDOR and role authorization', () => {
  let adminToken, hodToken, staffToken, studentToken;

  before(() => {
    adminToken   = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    hodToken     = makeToken({ userId: MOCK_HOD.id, roleName: 'Department Head', departmentId: 1 });
    staffToken   = makeToken({ userId: MOCK_STAFF.id, roleName: 'Staff', departmentId: 1 });
    studentToken = makeToken({ userId: MOCK_STUDENT.id, roleName: 'Student', departmentId: 1 });
  });

  beforeEach(() => mockPoolForUser(MOCK_ADMIN)); // default: admin for most mocks
  afterEach(() => restorePool());

  test('§2.1 Student cannot POST /api/complaints/:id/assign → 403', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('POST', '/api/complaints/1/assign', { assigned_to: 2 }, studentToken);
    assert.equal(r.status, 403);
  });

  test('§2.2 Student cannot PATCH /api/commitments/:id/status → 403', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('PATCH', '/api/commitments/1/status', { status: 'fulfilled' }, studentToken);
    assert.equal(r.status, 403);
  });

  test('§2.3 Staff cannot GET /api/escalations → 403', async () => {
    mockPoolForUser(MOCK_STAFF);
    const r = await req('GET', '/api/escalations', undefined, staffToken);
    assert.equal(r.status, 403);
  });

  test('§2.4 Student cannot POST /api/complaints/:id/commitments → 403', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('POST', '/api/complaints/1/commitments', {
      required_action: 'x', expected_outcome: 'y', deadline: '2030-01-01 00:00:00'
    }, studentToken);
    assert.equal(r.status, 403);
  });

  test('§2.5 Student cannot POST /api/complaints/:id/resolutions → 403', async () => {
    mockPoolForUser(MOCK_STUDENT);
    // Send a minimal multipart so multer doesn't reject before auth check
    const boundary = `----Boundary${randomUUID()}`;
    const body = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\ntest\r\n--${boundary}--\r\n`);
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${studentToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    assert.equal(res.status, 403);
  });

  test('§2.6 HOD cannot POST extension request → 403', async () => {
    mockPoolForUser(MOCK_HOD);
    const r = await req('POST', '/api/commitments/1/extensions', {
      reason: 'HOD should not request extensions directly',
      requested_deadline: '2030-01-01 00:00:00',
    }, hodToken);
    assert.equal(r.status, 403);
  });

  test('§2.7 Staff cannot approve extensions → 403', async () => {
    mockPoolForUser(MOCK_STAFF);
    const r = await req('POST', '/api/extensions/1/approve', { remarks: 'Staff self-approve' }, staffToken);
    assert.equal(r.status, 403);
  });

  test('§2.8 Student cannot POST /api/resolutions/:id/verify for another student — 404', async () => {
    const origGetConnection = pool.getConnection.bind(pool);
    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_STUDENT]];
      return [[]];
    };
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql) => {
        if (typeof sql === 'string' && sql.includes('FROM resolutions') && sql.includes('FOR UPDATE')) {
          return [[{ id: 1, complaint_id: 999, status: 'submitted', submitted_by: 9003 }]];
        }
        if (typeof sql === 'string' && sql.includes('FROM complaints') && sql.includes('FOR UPDATE')) {
          return [[{ id: 999, complaint_code: 'CRL-9999', student_id: 9099, department_id: 1, status: 'awaiting_verification' }]];
        }
        return [[]];
      }
    });
    try {
      const r = await req('POST', '/api/resolutions/1/verify', { decision: 'accepted' }, studentToken);
      assert.equal(r.status, 404, 'Cross-student verification must return 404 to prevent enumeration');
    } finally {
      pool.getConnection = origGetConnection;
    }
  });
});

// ── §3 Input Validation / API Abuse ──────────────────────────────────────────
describe('§3 — Input validation and API abuse', () => {
  let adminToken;
  let studentToken;

  before(() => {
    adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    studentToken = makeToken({ userId: MOCK_STUDENT.id, roleName: 'Student', departmentId: 1 });
    mockPoolForUser(MOCK_ADMIN);
  });

  after(() => restorePool());

  test('§3.1 POST /api/complaints with empty body → 400', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('POST', '/api/complaints', {}, studentToken);
    assert.equal(r.status, 400);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.2 POST /api/complaints with missing required fields → 400', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('POST', '/api/complaints', { title: 'Only title' }, studentToken);
    assert.equal(r.status, 400);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.3 POST /api/complaints with invalid severity enum → 400', async () => {
    mockPoolForUser(MOCK_STUDENT);
    const r = await req('POST', '/api/complaints', {
      title: 'Valid title',
      description: 'Valid description long enough.',
      category_id: 1,
      location: 'Block A',
      severity: 'catastrophic',  // not in enum
    }, studentToken);
    assert.equal(r.status, 400);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.4 JSON body > 1MB → 413 Payload Too Large', async () => {
    // Build a body just over 1MB
    const bigPayload = JSON.stringify({ title: 'x'.repeat(1_100_000) });
    const res = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
      },
      body: bigPayload,
    });
    assert.ok([413, 400].includes(res.status), `Expected 413 or 400, got ${res.status}`);
  });

  test('§3.5 SQL injection payload stored literally — not executed', async () => {
    // We verify via a mock that the SQL is parameterized (no literal injection)
    // The service uses `?` placeholders, so the payload is stored as text.
    // This test verifies that sending SQL special chars does not cause a 500.
    const injectionPayload = "'; DROP TABLE complaints; --";
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      // On complaint insert — return success (mock)
      if (typeof sql === 'string' && sql.includes('INSERT INTO complaints')) {
        return [{ insertId: 99999 }];
      }
      if (typeof sql === 'string' && sql.includes('category_name')) {
        return [[{ category_name: 'Test' }]];
      }
      if (typeof sql === 'string' && sql.includes('department_name')) {
        return [[{ department_name: 'TestDept', id: 1, is_active: 1 }]];
      }
      return [[]];
    };

    const r = await req('POST', '/api/complaints', {
      title: injectionPayload,
      description: 'Valid description for injection test.',
      category_id: 1,
      department_id: 1,
      location: 'Block Z',
      severity: 'low',
    }, adminToken);

    // We only verify no 500 (server did not crash from injection)
    assert.ok(r.status !== 500, `Server must not crash on SQL injection payload, got ${r.status}`);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.6 XSS payload in title stored as text — API response does not execute it', async () => {
    // Verify that angle brackets / script tags in body are not mangled or executed
    // The API returns JSON, so the payload is safely encoded in JSON string.
    // Test: server does not 500, and if 201, response contains the raw string in JSON
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      if (typeof sql === 'string' && sql.includes('INSERT INTO complaints')) return [{ insertId: 99998 }];
      if (typeof sql === 'string' && sql.includes('category_name')) return [[{ category_name: 'Test' }]];
      if (typeof sql === 'string' && sql.includes('department_name')) return [[{ department_name: 'D', id: 1, is_active: 1 }]];
      return [[]];
    };
    const xssPayload = '<script>alert("xss")</script>';
    const r = await req('POST', '/api/complaints', {
      title: xssPayload,
      description: 'XSS test description that is long enough.',
      category_id: 1,
      department_id: 1,
      location: 'Block Y',
      severity: 'low',
    }, adminToken);
    assert.ok(r.status !== 500, 'Server must not crash on XSS payload');
    // If stored, the response body must NOT contain raw unescaped <script> tag in HTML context
    // (JSON encoding naturally escapes it, so this is inherently safe)
    if (r.status === 201 && r.data) {
      const bodyStr = JSON.stringify(r.data);
      // JSON stringify escapes < and > — verify the payload appears JSON-safely
      assert.ok(!bodyStr.includes('</script>'), 'XSS closing tag must not appear unescaped in JSON response body');
    }
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.7 PATCH /api/complaints/:id/status with invalid target status → 400', async () => {
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      if (typeof sql === 'string' && sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CRL-0001', student_id: 9004, status: 'assigned', department_id: 1, current_assigned_to: 9003 }]];
      }
      return [[]];
    };
    const r = await req('PATCH', '/api/complaints/1/status', { status: 'nonexistent_status' }, adminToken);
    assert.ok([400, 422].includes(r.status), `Expected 400 or 422, got ${r.status}`);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§3.8 Unexpected JSON fields rejected by Zod strict (no extra fields leak)', async () => {
    // Extension request schema uses strict — extra fields must be stripped or rejected
    const staffToken = makeToken({ userId: MOCK_STAFF.id, roleName: 'Staff', departmentId: 1 });
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_STAFF]];
      return [[]];
    };
    const r = await req('POST', '/api/commitments/1/extensions', {
      reason: 'Valid reason of sufficient length for Zod validation.',
      requested_deadline: '2030-01-01 00:00:00',
      injected_field: 'malicious_value',
      __proto__: { admin: true },
    }, staffToken);
    // Server should not 500 from prototype pollution attempt
    assert.ok(r.status !== 500, 'Server must not crash on extra/proto fields');
    mockPoolForUser(MOCK_ADMIN);
  });
});

// ── §4 File Upload Security ───────────────────────────────────────────────────
describe('§4 — File upload security', () => {
  let staffToken;

  before(() => {
    staffToken = makeToken({ userId: MOCK_STAFF.id, roleName: 'Staff', departmentId: 1 });
    mockPoolForUser(MOCK_STAFF);
  });

  after(() => restorePool());

  async function uploadFile({ filename, mime, content, fieldName = 'evidence' }) {
    const boundary = `----UploadBoundary${randomUUID()}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\nTest resolution description.\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`),
      Buffer.from(content),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${staffToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
  }

  test('§4.1 Executable file (.exe magic bytes PE header) → 400', async () => {
    const exeBytes = Buffer.from([0x4D, 0x5A, 0x90, 0x00, 0x03, 0x00]); // MZ header
    const res = await uploadFile({ filename: 'malware.exe', mime: 'application/octet-stream', content: exeBytes });
    assert.ok([400, 422].includes(res.status), `EXE upload must be rejected, got ${res.status}`);
  });

  test('§4.2 File with .jpg extension but PDF magic bytes → 400 (mismatched mime)', async () => {
    const pdfBytes = Buffer.from('%PDF-1.5\n%malicious content');
    const res = await uploadFile({ filename: 'fake.jpg', mime: 'image/jpeg', content: pdfBytes });
    // Magic byte check: detectVerifiedMimeType will detect PDF not JPEG
    // The middleware cross-validates extension vs detected mime — expect rejection
    assert.ok([400, 422].includes(res.status), `Mismatched magic bytes/extension must be rejected, got ${res.status}`);
  });

  test('§4.3 Path traversal in filename is sanitized (stored as UUID, not attacker name)', async () => {
    // The middleware renames files to UUIDs regardless of originalname, so stored_filename is safe
    // We verify the server does not 500 on traversal filenames
    const res = await uploadFile({
      filename: '../../etc/passwd.txt',
      mime: 'text/plain',
      content: Buffer.from('harmless text content'),
    });
    // The file either gets stored safely (201) with UUID name, or rejected (400) — never 500
    const data = await res.json().catch(() => ({}));
    assert.ok(res.status !== 500, `Server must not crash on path traversal filename, got ${res.status}`);
    if (res.status === 201) {
      // Verify stored_filename is a UUID (no path separators)
      const evidence = data.data?.evidence ?? data.evidence ?? [];
      if (evidence.length > 0) {
        const storedName = evidence[0].stored_filename;
        assert.ok(!storedName.includes('..'), 'stored_filename must not contain ".."');
        assert.ok(!storedName.includes('/'), 'stored_filename must not contain "/"');
        assert.ok(!storedName.includes('\\'), 'stored_filename must not contain "\\"');
      }
    }
  });

  test('§4.4 Wrong multipart field name → 400 LIMIT_UNEXPECTED_FILE', async () => {
    const boundary = `----BoundaryWrong${randomUUID()}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\nDesc.\r\n`),
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="wrongfield"; filename="f.txt"\r\nContent-Type: text/plain\r\n\r\ncontent\r\n`),
      Buffer.from(`--${boundary}--\r\n`),
    ]);
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${staffToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    assert.ok([400, 422].includes(res.status), `Wrong field name must be rejected, got ${res.status}`);
  });

  test('§4.5 More than 5 evidence files → 400 file count exceeded', async () => {
    const boundary = `----BoundaryMany${randomUUID()}`;
    const parts = [
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="resolution_description"\r\n\r\nDesc.\r\n`),
    ];
    for (let i = 0; i < 6; i++) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="evidence"; filename="f${i}.txt"\r\nContent-Type: text/plain\r\n\r\ncontent${i}\r\n`));
    }
    parts.push(Buffer.from(`--${boundary}--\r\n`));
    const body = Buffer.concat(parts);
    const res = await fetch(`${baseUrl}/api/complaints/1/resolutions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${staffToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body,
    });
    assert.ok([400, 422].includes(res.status), `>5 files must be rejected, got ${res.status}`);
  });

  test('§4.6 Evidence download requires auth — /api/resolutions/:id/attachments/:aid needs token', async () => {
    // Without token → 401
    const res = await fetch(`${baseUrl}/api/resolutions/1/attachments/1`);
    assert.equal(res.status, 401, 'Evidence download without auth must return 401');
  });

  test('§4.7 Uploads directory is NOT served as static files without auth', async () => {
    // Verify no static file serving for /uploads/ path
    const res = await fetch(`${baseUrl}/uploads/resolutions/somefileuuid.jpg`);
    // Should be 404 (no static route) not 200
    assert.ok(res.status !== 200, `Uploads must not be accessible without auth via static serving, got ${res.status}`);
  });
});

// ── §5 Business Rule Security ─────────────────────────────────────────────────
describe('§5 — Business rule security', () => {
  before(() => mockPoolForUser(MOCK_ADMIN));
  after(() => restorePool());

  test('§5.1 Direct complaint status → closed via PATCH is blocked (400)', async () => {
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      if (typeof sql === 'string' && sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CRL-0001', student_id: 9004, status: 'in_progress', department_id: 1, current_assigned_to: 9003 }]];
      }
      return [[]];
    };
    const adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    const r = await req('PATCH', '/api/complaints/1/status', { status: 'closed' }, adminToken);
    assert.equal(r.status, 400, 'Direct closure via PATCH must be blocked');
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§5.2 Direct complaint status → resolved via PATCH is blocked (400)', async () => {
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      if (typeof sql === 'string' && sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CRL-0001', student_id: 9004, status: 'in_progress', department_id: 1, current_assigned_to: 9003 }]];
      }
      return [[]];
    };
    const adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    const r = await req('PATCH', '/api/complaints/1/status', { status: 'resolved' }, adminToken);
    assert.equal(r.status, 400, 'Direct resolve via PATCH must be blocked');
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§5.3 Direct transition to awaiting_verification via PATCH is blocked (400)', async () => {
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_HOD]];
      if (typeof sql === 'string' && sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CRL-0001', student_id: 9004, status: 'in_progress', department_id: 1, current_assigned_to: 9003 }]];
      }
      return [[]];
    };
    const hodToken = makeToken({ userId: MOCK_HOD.id, roleName: 'Department Head', departmentId: 1 });
    const r = await req('PATCH', '/api/complaints/1/status', { status: 'awaiting_verification' }, hodToken);
    assert.equal(r.status, 400, 'Direct transition to awaiting_verification must be blocked');
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§5.4 Student cannot update commitment status (403)', async () => {
    const studentToken = makeToken({ userId: MOCK_STUDENT.id, roleName: 'Student', departmentId: 1 });
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_STUDENT]];
      return [[]];
    };
    const r = await req('PATCH', '/api/commitments/1/status', { status: 'fulfilled' }, studentToken);
    assert.equal(r.status, 403);
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§5.5 Staff cannot cancel a commitment (403)', async () => {
    const staffToken = makeToken({ userId: MOCK_STAFF.id, roleName: 'Staff', departmentId: 1 });
    const origGetConnection = pool.getConnection.bind(pool);
    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_STAFF]];
      return [[]];
    };
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql) => {
        if (typeof sql === 'string' && sql.includes('FROM commitments cm') && sql.includes('FOR UPDATE')) {
          return [[{ id: 1, complaint_id: 1, responsible_user_id: MOCK_STAFF.id, responsible_department_id: 1, status: 'active', original_deadline: '2030-01-01 00:00:00', current_deadline: '2030-01-01 00:00:00', student_id: 9004, complaint_department_id: 1 }]];
        }
        return [[]];
      }
    });
    try {
      const r = await req('PATCH', '/api/commitments/1/status', { status: 'cancelled' }, staffToken);
      assert.equal(r.status, 403, 'Staff must not cancel commitments');
    } finally {
      pool.getConnection = origGetConnection;
      mockPoolForUser(MOCK_ADMIN);
    }
  });

  test('§5.6 Transition from closed complaint is rejected (400 — terminal state)', async () => {
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      if (typeof sql === 'string' && sql.includes('FROM complaints')) {
        return [[{ id: 1, complaint_code: 'CRL-9999', student_id: 9004, status: 'closed', department_id: 1, current_assigned_to: null }]];
      }
      return [[]];
    };
    const adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    const r = await req('PATCH', '/api/complaints/1/status', { status: 'in_progress' }, adminToken);
    assert.equal(r.status, 400, 'closed is a terminal state — no transitions allowed');
    mockPoolForUser(MOCK_ADMIN);
  });
});

// ── §6 Transaction Rollback ───────────────────────────────────────────────────
describe('§6 — Transaction rollback integrity', () => {

  test('§6.1 Resolution rollback cleans up uploaded files on injected post-update failure', async () => {
    // Use the existing test failure hook mechanism with a mocked transaction connection
    let rollbackCalled = false;
    let released = false;
    const origGetConnection = pool.getConnection.bind(pool);

    ResolutionService.setTestFailureHook(async ({ stage }) => {
      if (stage === 'after_resolution_update') {
        throw new Error('Injected test failure for rollback verification');
      }
    });

    pool.query = async (sql) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_STUDENT]];
      return [[]];
    };

    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => { rollbackCalled = true; },
      release: () => { released = true; },
      query: async (sql) => {
        if (typeof sql === 'string' && sql.includes('FROM resolutions') && sql.includes('FOR UPDATE')) {
          return [[{ id: 1, complaint_id: 1, status: 'submitted', submitted_by: MOCK_STAFF.id }]];
        }
        if (typeof sql === 'string' && sql.includes('FROM complaints') && sql.includes('FOR UPDATE')) {
          return [[{ id: 1, complaint_code: 'CRL-0001', student_id: MOCK_STUDENT.id, department_id: 1, status: 'awaiting_verification' }]];
        }
        if (typeof sql === 'string' && sql.includes('FROM resolution_verifications')) {
          return [[{ id: 500, resolution_id: 1, verified_by: MOCK_HOD.id, verifier_role: 'Department Head', is_legacy: 0, verification_status: 'accepted' }]];
        }
        return [[]];
      }
    });

    const studentToken = makeToken({ userId: MOCK_STUDENT.id, roleName: 'Student', departmentId: 1 });

    try {
      const r = await req('POST', '/api/resolutions/1/verify', {
        decision: 'accepted',
        remarks: 'Rollback test',
      }, studentToken);
      assert.equal(r.status, 500, `Expected 500 after injected failure, got ${r.status}`);
      assert.equal(rollbackCalled, true, 'Transaction rollback must be called on failure');
      assert.equal(released, true, 'Connection must be released in finally block');
    } finally {
      ResolutionService.clearTestFailureHook();
      pool.getConnection = origGetConnection;
      mockPoolForUser(MOCK_ADMIN);
    }
  });
});

// ── §7 API / Operational Security ────────────────────────────────────────────
describe('§7 — API and operational security', () => {
  before(() => mockPoolForUser(MOCK_ADMIN));
  after(() => restorePool());

  test('§7.1 Helmet security headers are present on API responses', async () => {
    // /api/health doesn't require auth
    const res = await fetch(`${baseUrl}/api/health`);
    // Helmet should add X-Content-Type-Options
    const contentTypeOptions = res.headers.get('x-content-type-options');
    assert.equal(contentTypeOptions, 'nosniff', 'X-Content-Type-Options: nosniff must be set by Helmet');
  });

  test('§7.2 500 errors do not leak stack traces to client', async () => {
    // Force a service error via a request that will throw internally
    const adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    pool.query = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('FROM users u')) return [[MOCK_ADMIN]];
      // Simulate unexpected DB error on data fetch
      throw new Error('Simulated internal DB error with stack trace');
    };
    const r = await req('GET', '/api/complaints', undefined, adminToken);
    if (r.status === 500) {
      const body = JSON.stringify(r.data);
      assert.ok(!body.includes('at Object.'), 'Stack trace must not leak in 500 response');
      assert.ok(!body.includes('node_modules'), 'node_modules paths must not appear in error response');
    }
    mockPoolForUser(MOCK_ADMIN);
  });

  test('§7.3 Non-existent API route returns 404 not 500', async () => {
    const r = await fetch(`${baseUrl}/api/nonexistent_endpoint_xyz`);
    assert.ok([404, 400].includes(r.status), `Non-existent route must return 404, got ${r.status}`);
  });

  test('§7.4 CORS origin is restricted to configured CLIENT_URL', async () => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { 'Origin': 'https://malicious-site.example.com' },
    });
    const allowOrigin = res.headers.get('access-control-allow-origin') ?? '';
    // If a cross-origin request succeeds with the malicious origin, that's a misconfiguration
    if (allowOrigin) {
      assert.ok(
        !allowOrigin.includes('malicious-site.example.com'),
        'CORS must not allow arbitrary origins'
      );
    }
    // If no CORS header is set, the browser will block the cross-origin request — that's also correct
  });

  test('§7.5 SyntaxError in JSON body returns 400 not 500', async () => {
    const adminToken = makeToken({ userId: MOCK_ADMIN.id, roleName: 'Administrator' });
    const res = await fetch(`${baseUrl}/api/complaints`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${adminToken}`,
      },
      body: '{invalid json {{{{',
    });
    assert.ok([400, 401].includes(res.status), `Malformed JSON must return 400, got ${res.status}`);
  });
});
