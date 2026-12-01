import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import app from '../src/app.js';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { EscalationService } from '../src/services/escalation.service.js';

describe('Task 20.2 — Escalation API Routes & Authorization Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;
  const originalGetConnection = pool.getConnection;

  const mockUsers = {
    1: { id: 1, full_name: 'Student One', role: 'Student', is_active: 1, department_id: 10 },
    2: { id: 2, full_name: 'Staff One', role: 'Staff', is_active: 1, department_id: 10 },
    3: { id: 3, full_name: 'HOD Dept10', role: 'Department Head', is_active: 1, department_id: 10 },
    4: { id: 4, full_name: 'HOD Dept20', role: 'Department Head', is_active: 1, department_id: 20 },
    5: { id: 5, full_name: 'Admin One', role: 'Administrator', is_active: 1, department_id: null },
    6: { id: 6, full_name: 'New HOD Dept10', role: 'Department Head', is_active: 1, department_id: 10 },
    7: { id: 7, full_name: 'Former HOD Demoted', role: 'Staff', is_active: 1, department_id: 10 },
    8: { id: 8, full_name: 'Former HOD Transferred', role: 'Department Head', is_active: 1, department_id: 20 }
  };

  let escState = {};

  function resetEscState() {
    escState = {
      101: {
        id: 101,
        commitment_id: 501,
        complaint_id: 601,
        complaint_code: 'CMP-601',
        complaint_title: 'Lab AC broken',
        current_department_id: 10,
        department_name: 'CSE',
        escalated_to: 3,
        escalated_by: null,
        escalation_level: 1,
        reason: 'Overdue commitment',
        status: 'open',
        acknowledged_by: null,
        acknowledged_at: null,
        resolved_by: null,
        resolved_at: null,
        resolution_remarks: null,
        commitment_status: 'overdue',
        current_deadline: new Date('2026-11-27T10:00:00Z'),
        created_at: new Date('2026-11-27T10:01:00Z'),
        updated_at: new Date('2026-11-27T10:01:00Z')
      },
      102: {
        id: 102,
        commitment_id: 502,
        complaint_id: 602,
        complaint_code: 'CMP-602',
        complaint_title: 'Projector broken',
        current_department_id: 20,
        department_name: 'ECE',
        escalated_to: 4,
        escalated_by: null,
        escalation_level: 1,
        reason: 'Overdue commitment',
        status: 'open',
        acknowledged_by: null,
        acknowledged_at: null,
        resolved_by: null,
        resolved_at: null,
        resolution_remarks: null,
        commitment_status: 'overdue',
        current_deadline: new Date('2026-11-27T10:00:00Z'),
        created_at: new Date('2026-11-27T10:01:00Z'),
        updated_at: new Date('2026-11-27T10:01:00Z')
      }
    };
  }

  async function apiReq(method, path, userId, body = null) {
    const token = signToken({ userId });
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: body !== null ? JSON.stringify(body) : undefined
    });
    const data = await res.json();
    return { status: res.status, body: data };
  }

  function handleQuery(sql, params = []) {
    if (sql.includes('FROM users u') && sql.includes('JOIN roles r') && sql.includes('WHERE u.id = ?')) {
      const u = mockUsers[params[0]];
      return Promise.resolve([u ? [{ ...u, email: `${u.role.toLowerCase()}@test.edu`, student_identifier: null, department_name: 'CSE' }] : []]);
    }
    if (sql.includes('SELECT COUNT(*) AS total') && sql.includes('FROM escalations e')) {
      const list = Object.values(escState).filter((e) => {
        if (sql.includes('COALESCE(c.department_id, cm.responsible_department_id) = ?')) {
          return e.current_department_id === Number(params[0]);
        }
        return true;
      });
      return Promise.resolve([[{ total: list.length }]]);
    }
    if (sql.includes('FROM escalations e') && sql.includes('ORDER BY e.created_at DESC')) {
      const list = Object.values(escState).filter((e) => {
        if (sql.includes('COALESCE(c.department_id, cm.responsible_department_id) = ?')) {
          return e.current_department_id === Number(params[0]);
        }
        return true;
      });
      return Promise.resolve([list]);
    }
    if (sql.includes('FROM escalations e') && sql.includes('WHERE e.id = ?')) {
      const e = escState[Number(params[0])];
      return Promise.resolve([e ? [e] : []]);
    }
    if (sql.startsWith('UPDATE escalations') && sql.includes("status = 'acknowledged'")) {
      const [userId, escId] = params;
      if (escState[escId]) {
        escState[escId].status = 'acknowledged';
        escState[escId].acknowledged_by = userId;
        escState[escId].acknowledged_at = new Date();
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    }
    if (sql.startsWith('UPDATE escalations') && sql.includes("status = 'resolved'")) {
      const [userId, remarks, escId] = params;
      if (escState[escId]) {
        escState[escId].status = 'resolved';
        escState[escId].resolved_by = userId;
        escState[escId].resolved_at = new Date();
        escState[escId].resolution_remarks = remarks;
      }
      return Promise.resolve([{ affectedRows: 1 }]);
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      return Promise.resolve([{ insertId: 1 }]);
    }
    if (sql.includes('SELECT id, status') && sql.includes('FROM escalations') && sql.includes('WHERE commitment_id = ?')) {
      const matches = Object.values(escState).filter(
        (e) => e.commitment_id === Number(params[0]) && ['open', 'acknowledged'].includes(e.status)
      );
      return Promise.resolve([matches]);
    }
    return Promise.resolve([[]]);
  }

  before(() => {
    process.env.JWT_SECRET = 'escalation_test_secret_key_at_least_32chars!';
    resetEscState();

    pool.query = (sql, params) => handleQuery(sql, params);
    pool.getConnection = async () => ({
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: (sql, params) => handleQuery(sql, params)
    });

    server = http.createServer(app);
    return new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(() => {
    pool.query = originalPoolQuery;
    pool.getConnection = originalGetConnection;
    process.env.JWT_SECRET = originalSecret;
    return new Promise((resolve) => server.close(resolve));
  });

  test('Student receives 403 on GET /api/escalations', async () => {
    const res = await apiReq('GET', '/api/escalations', 1);
    assert.equal(res.status, 403);
  });

  test('Staff receives 403 on GET /api/escalations', async () => {
    const res = await apiReq('GET', '/api/escalations', 2);
    assert.equal(res.status, 403);
  });

  test('HOD can access own department escalations (200)', async () => {
    resetEscState();
    const res = await apiReq('GET', '/api/escalations', 3);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.escalations.length, 1);
    assert.equal(res.body.data.escalations[0].department_id, 10);
  });

  test('HOD receives 403 when querying another department via query param', async () => {
    const res = await apiReq('GET', '/api/escalations?department_id=20', 3);
    assert.equal(res.status, 403);
  });

  test('HOD receives 403 when accessing another department escalation by ID', async () => {
    const res = await apiReq('GET', '/api/escalations/102', 3);
    assert.equal(res.status, 403);
  });

  test('Administrator has global access across all departments', async () => {
    resetEscState();
    const res = await apiReq('GET', '/api/escalations', 5);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.escalations.length, 2);
  });

  test('Client-supplied actor fields like acknowledged_by are rejected (400)', async () => {
    resetEscState();
    const res = await apiReq('PATCH', '/api/escalations/101/acknowledge', 3, { acknowledged_by: 999 });
    assert.equal(res.status, 400);
  });

  test('HOD can acknowledge own department open escalation and repeated acknowledge returns 409', async () => {
    resetEscState();
    const first = await apiReq('PATCH', '/api/escalations/101/acknowledge', 3, {});
    assert.equal(first.status, 200);
    assert.equal(first.body.data.escalation.status, 'acknowledged');
    assert.equal(first.body.data.escalation.acknowledged_by, 3);

    const second = await apiReq('PATCH', '/api/escalations/101/acknowledge', 3, {});
    assert.equal(second.status, 409);
  });

  test('Resolve requires meaningful remarks (>= 5 chars) and rejects already resolved (409)', async () => {
    resetEscState();
    const shortRes = await apiReq('PATCH', '/api/escalations/101/resolve', 3, { remarks: 'ok' });
    assert.equal(shortRes.status, 400);

    const okRes = await apiReq('PATCH', '/api/escalations/101/resolve', 3, { remarks: 'Staff reassigned and issue fixed.' });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.data.escalation.status, 'resolved');

    const dupRes = await apiReq('PATCH', '/api/escalations/101/resolve', 3, { remarks: 'Duplicate resolve attempt.' });
    assert.equal(dupRes.status, 409);
  });

  test('resolveEscalationsForCommitment auto-resolves open/acknowledged escalations', async () => {
    resetEscState();
    const conn = await pool.getConnection();
    const count = await EscalationService.resolveEscalationsForCommitment(conn, 501, 2, 'Fulfilled by staff');
    assert.equal(count, 1);
    assert.equal(escState[101].status, 'resolved');
    assert.equal(escState[101].resolved_by, 2);
  });

  test('Newly appointed HOD of dept 10 can view and acknowledge open escalation even though escalated_to=3', async () => {
    resetEscState();
    const listRes = await apiReq('GET', '/api/escalations', 6);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.escalations[0].id, 101);
    assert.equal(listRes.body.data.escalations[0].escalated_to, 3);

    const ackRes = await apiReq('PATCH', '/api/escalations/101/acknowledge', 6, {});
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.body.data.escalation.acknowledged_by, 6);
  });

  test('Former HOD demoted to Staff or transferred to dept 20 loses access (403)', async () => {
    resetEscState();
    const demotedRes = await apiReq('GET', '/api/escalations/101', 7);
    assert.equal(demotedRes.status, 403);

    const transferredRes = await apiReq('GET', '/api/escalations/101', 8);
    assert.equal(transferredRes.status, 403);
  });

  test('Department transfer of complaint immediately shifts HOD access to new department', async () => {
    resetEscState();
    escState[101].current_department_id = 20; // Transferred from dept 10 to dept 20
    const oldHodRes = await apiReq('GET', '/api/escalations/101', 3);
    assert.equal(oldHodRes.status, 403);

    const newDeptHodRes = await apiReq('GET', '/api/escalations/101', 4);
    assert.equal(newDeptHodRes.status, 200);
  });
});
