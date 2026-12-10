import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  LifecycleOrchestratorService,
  computeDeterministicLifecycleProgress
} from '../src/services/lifecycle-orchestrator.service.js';
import { createLifecycleV2Router } from '../src/routes/lifecycle-v2.routes.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';

describe('Task 46 — Full-Stack Lifecycle Contract & Mocked HTTP E2E Verification', () => {
  function makeMockDb() {
    const state = {
      complaint: { id: 100, student_id: 6, department_id: 10, status: 'submitted', current_assigned_to: null },
      resolutions: [],
      verifications: [],
      history: [],
      triageHistory: [],
      audits: []
    };
    const conn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params = []) => {
        if (sql.includes('FROM complaints c') || sql.includes('FROM complaints WHERE id = ?')) return [[{ ...state.complaint }]];
        if (sql.includes('FROM departments WHERE id = ?')) return [[{ id: 10, department_name: 'CSE' }]];
        if (sql.includes('FROM users u JOIN roles r')) return [[{ id: 4, department_id: 10, role_name: 'Staff' }]];
        if (sql.includes('UPDATE complaints')) { state.complaint.status = params[0]; return [{ affectedRows: 1 }]; }
        if (sql.includes('INSERT INTO complaint_assignments')) { state.complaint.current_assigned_to = params[1]; return [{ insertId: 1 }]; }
        if (sql.includes('COALESCE(MAX(cycle_number), 0)')) return [[{ max_cycle: state.resolutions.reduce((m, r) => Math.max(m, r.cycle_number), 0) }]];
        if (sql.includes('INSERT INTO resolutions')) {
          const id = 500 + state.resolutions.length + 1;
          state.resolutions.push({ id, complaint_id: params[0], cycle_number: params[1], status: 'submitted' });
          return [{ insertId: id }];
        }
        if (sql.includes('FROM resolutions WHERE id = ?')) {
          const found = state.resolutions.find((r) => r.id === Number(params[0]));
          return [found ? [{ ...found }] : []];
        }
        if (sql.includes('FROM resolutions WHERE complaint_id = ?')) return [[...state.resolutions].reverse()];
        if (sql.includes('FROM resolution_verifications WHERE resolution_id = ?')) {
          return [state.verifications.filter((v) => v.resolution_id === Number(params[0]))];
        }
        if (sql.includes('INSERT INTO resolution_verifications')) {
          state.verifications.push({
            resolution_id: params[0], verified_by: params[1], verifier_role: params[2],
            is_legacy: false, verification_status: params[3]
          });
          return [{ insertId: state.verifications.length }];
        }
        if (sql.includes('UPDATE resolutions SET status = ?')) {
          const found = state.resolutions.find((r) => r.id === Number(params[1]));
          if (found) found.status = params[0];
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO complaint_verification_history')) { state.triageHistory.push(params); return [{ insertId: 1 }]; }
        if (sql.includes('INSERT INTO complaint_status_history')) { state.history.push(params); return [{ insertId: 1 }]; }
        if (sql.includes('INSERT INTO audit_logs')) { state.audits.push(params); return [{ insertId: 1 }]; }
        return [[]];
      }
    };
    return { state, dbPool: { getConnection: async () => conn, query: conn.query } };
  }

  async function withTestServer(orchestrator, fn) {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task46_cross_layer_e2e_secret_32_chars!';
    const users = {
      1: { id: 1, full_name: 'Admin', email: 'a@t.edu', is_active: 1, role: 'Administrator', department_id: null },
      2: { id: 2, full_name: 'HOD CSE', email: 'h@t.edu', is_active: 1, role: 'Department Head', department_id: 10 },
      3: { id: 3, full_name: 'HOD ECE', email: 'he@t.edu', is_active: 1, role: 'Department Head', department_id: 20 },
      4: { id: 4, full_name: 'Staff CSE', email: 'st@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
      5: { id: 5, full_name: 'Staff Other', email: 'so@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
      6: { id: 6, full_name: 'Student Owner', email: 's1@t.edu', is_active: 1, role: 'Student', department_id: 10 },
      7: { id: 7, full_name: 'Student Other', email: 's2@t.edu', is_active: 1, role: 'Student', department_id: 10 }
    };
    pool.query = async (_sql, params) => [[users[params?.[0]]].filter(Boolean)];

    const app = express();
    app.use(express.json());
    app.use('/api/lifecycle', createLifecycleV2Router({ orchestrator }));
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/lifecycle`;
    const call = async (path, method, userId, body = null) => {
      const token = signToken({ userId, roleName: users[userId].role });
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: body ? JSON.stringify(body) : undefined
      });
      return { status: res.status, json: await res.json() };
    };

    try {
      await fn(call);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      pool.query = origQuery;
      process.env.JWT_SECRET = origSecret;
    }
  }

  test('Scenario A & E: Full 9-step resolution + authorization boundaries over HTTP', async () => {
    const { dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      // Unauthorized student cannot call admin-verify (403)
      const unauthAdmin = await call('/complaints/100/admin-verify', 'POST', 6, { decision: 'approved' });
      assert.equal(unauthAdmin.status, 403);

      assert.equal((await call('/complaints/100/admin-verify', 'POST', 1, { decision: 'approved', remarks: 'Valid' })).json.data.status, 'admin_verified');

      // Other dept HOD blocked (403)
      assert.equal((await call('/complaints/100/hod-verify', 'POST', 3, { decision: 'approved' })).status, 403);
      assert.equal((await call('/complaints/100/hod-verify', 'POST', 2, { decision: 'approved', remarks: 'CSE' })).json.data.status, 'hod_verified');

      assert.equal((await call('/complaints/100/assign', 'POST', 2, { assigned_to: 4 })).json.data.status, 'assigned');

      // Unassigned staff blocked (403)
      assert.equal((await call('/complaints/100/investigate', 'POST', 5, {})).status, 403);
      assert.equal((await call('/complaints/100/investigate', 'POST', 4, {})).json.data.status, 'in_progress');

      const prop = await call('/complaints/100/resolutions', 'POST', 4, { resolution_description: 'Replaced faulty HDMI cable.' });
      assert.equal(prop.status, 201);
      const resId = prop.json.data.resolutionId;

      // Cross-student blocked (404)
      assert.equal((await call('/complaints/100/progress', 'GET', 7)).status, 404);

      // Student accepts first -> NOT closed yet (90%)
      const sConfirm = await call(`/resolutions/${resId}/confirm`, 'POST', 6, { decision: 'accepted' });
      assert.equal(sConfirm.json.data.isFinallyResolved, false);
      assert.equal((await call('/complaints/100/progress', 'GET', 6)).json.data.progressPercent, 90);

      // Duplicate Student confirmation rejected (409)
      assert.equal((await call(`/resolutions/${resId}/confirm`, 'POST', 6, { decision: 'accepted' })).status, 409);

      // HOD accepts second -> NOW closed (100%)
      const hConfirm = await call(`/resolutions/${resId}/confirm`, 'POST', 2, { decision: 'accepted' });
      assert.equal(hConfirm.json.data.isFinallyResolved, true);
      assert.equal(hConfirm.json.data.complaintStatus, 'closed');
      assert.equal((await call('/complaints/100/progress', 'GET', 1)).json.data.progressPercent, 100);
    });
  });

  test('Scenarios B & C & Progress Policy: Dispute reopens without regressing subsequent cycle progress', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      await call('/complaints/100/admin-verify', 'POST', 1, { decision: 'approved' });
      await call('/complaints/100/hod-verify', 'POST', 2, { decision: 'approved' });
      await call('/complaints/100/assign', 'POST', 2, { assigned_to: 4 });
      await call('/complaints/100/investigate', 'POST', 4, {});
      const p1 = await call('/complaints/100/resolutions', 'POST', 4, { resolution_description: 'First resolution proposal.' });

      // Student accepts, HOD disputes -> reopened
      await call(`/resolutions/${p1.json.data.resolutionId}/confirm`, 'POST', 6, { decision: 'accepted' });
      const d1 = await call(`/resolutions/${p1.json.data.resolutionId}/confirm`, 'POST', 2, { decision: 'disputed', remarks: 'Needs full lab test.' });
      assert.equal(d1.json.data.complaintStatus, 'reopened');

      // Verify monotonic subsequent-cycle progress: reopened (50%) -> assigned (55%) -> in_progress (65%)
      assert.equal((await call('/complaints/100/progress', 'GET', 6)).json.data.progressPercent, 50);
      await call('/complaints/100/assign', 'POST', 2, { assigned_to: 4 });
      assert.equal((await call('/complaints/100/progress', 'GET', 6)).json.data.progressPercent, 55);
      await call('/complaints/100/investigate', 'POST', 4, {});
      assert.equal((await call('/complaints/100/progress', 'GET', 6)).json.data.progressPercent, 65);

      const p2 = await call('/complaints/100/resolutions', 'POST', 4, { resolution_description: 'Second resolution with test proof.' });
      assert.equal(p2.json.data.cycleNumber, 2);
      assert.equal(state.resolutions.length, 2);
    });

    // Direct unit check on rejected terminal progress
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'rejected' } }).progressPercent, 0);
  });
});
