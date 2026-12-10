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

describe('Task 48 — Complete Lifecycle E2E, Concurrency, Authorization & Multi-Cycle Progress Coverage', () => {
  function makeMockDb(initialComplaint = {}) {
    const state = {
      complaint: {
        id: 200,
        student_id: 6,
        department_id: 10,
        status: 'submitted',
        current_assigned_to: null,
        ...initialComplaint
      },
      resolutions: [],
      verifications: [],
      history: [],
      triageHistory: [],
      audits: []
    };

    const queryImpl = async (sql, params = []) => {
      if (sql.includes('FROM complaints c') || sql.includes('FROM complaints WHERE id = ?')) {
        const id = Number(params[0]);
        return [id === state.complaint.id ? [{ ...state.complaint }] : []];
      }
      if (sql.includes('FROM departments WHERE id = ?')) {
        const deptId = Number(params[0]);
        const names = { 10: 'CSE', 20: 'ECE' };
        return [names[deptId] ? [{ id: deptId, department_name: names[deptId] }] : []];
      }
      if (sql.includes('FROM users u JOIN roles r')) {
        const uid = Number(params[0]);
        const staffMap = {
          4: { id: 4, department_id: 10, role_name: 'Staff' },
          5: { id: 5, department_id: 10, role_name: 'Staff' },
          8: { id: 8, department_id: 20, role_name: 'Staff' }
        };
        return [staffMap[uid] ? [staffMap[uid]] : []];
      }
      if (sql.includes('UPDATE complaints')) {
        state.complaint.status = params[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO complaint_assignments')) {
        state.complaint.current_assigned_to = Number(params[1]);
        return [{ insertId: 1 }];
      }
      if (sql.includes('COALESCE(MAX(cycle_number), 0)')) {
        return [[{ max_cycle: state.resolutions.reduce((m, r) => Math.max(m, r.cycle_number), 0) }]];
      }
      if (sql.includes('INSERT INTO resolutions')) {
        const id = 700 + state.resolutions.length + 1;
        state.resolutions.push({
          id,
          complaint_id: Number(params[0]),
          cycle_number: Number(params[1]),
          status: 'submitted'
        });
        return [{ insertId: id }];
      }
      if (sql.includes('FROM resolutions WHERE id = ?')) {
        const found = state.resolutions.find((r) => r.id === Number(params[0]));
        return [found ? [{ ...found }] : []];
      }
      if (sql.includes('FROM resolutions WHERE complaint_id = ?')) {
        return [[...state.resolutions].reverse()];
      }
      if (sql.includes('FROM resolution_verifications WHERE resolution_id = ?')) {
        return [state.verifications.filter((v) => v.resolution_id === Number(params[0]))];
      }
      if (sql.includes('FROM resolution_verifications rv')) {
        const latest = [...state.resolutions].reverse()[0];
        if (!latest) return [[]];
        return [state.verifications.filter((v) => v.resolution_id === latest.id)];
      }
      if (sql.includes('INSERT INTO resolution_verifications')) {
        const resId = Number(params[0]);
        const role = params[2];
        const dup = state.verifications.find(
          (v) => v.resolution_id === resId && !v.is_legacy && v.verifier_role === role
        );
        if (dup) {
          const err = new Error('Duplicate active confirmation');
          err.code = 'ER_DUP_ENTRY';
          throw err;
        }
        state.verifications.push({
          id: state.verifications.length + 1,
          resolution_id: resId,
          verified_by: Number(params[1]),
          verifier_role: role,
          is_legacy: false,
          verification_status: params[3]
        });
        return [{ insertId: state.verifications.length }];
      }
      if (sql.includes('UPDATE resolutions SET status = ?')) {
        const found = state.resolutions.find((r) => r.id === Number(params[1]));
        if (found) found.status = params[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO complaint_verification_history')) {
        state.triageHistory.push(params);
        return [{ insertId: state.triageHistory.length }];
      }
      if (sql.includes('INSERT INTO complaint_status_history')) {
        state.history.push(params);
        return [{ insertId: state.history.length }];
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        state.audits.push(params);
        return [{ insertId: state.audits.length }];
      }
      return [[]];
    };

    // Serialize transactions to mirror InnoDB row locks (SELECT ... FOR UPDATE)
    let txQueue = Promise.resolve();
    const dbPool = {
      query: queryImpl,
      getConnection: async () => {
        const prev = txQueue;
        let releaseTx;
        txQueue = new Promise((r) => { releaseTx = r; });
        await prev;
        return {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => releaseTx(),
          query: queryImpl
        };
      }
    };

    return { state, dbPool };
  }

  async function withTestServer(orchestrator, fn) {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task48_lifecycle_e2e_secret_32_chars!!';

    const users = {
      1: { id: 1, full_name: 'Admin User', email: 'admin@t.edu', is_active: 1, role: 'Administrator', department_id: null },
      2: { id: 2, full_name: 'HOD CSE', email: 'hod.cse@t.edu', is_active: 1, role: 'Department Head', department_id: 10 },
      3: { id: 3, full_name: 'HOD ECE', email: 'hod.ece@t.edu', is_active: 1, role: 'Department Head', department_id: 20 },
      4: { id: 4, full_name: 'Staff CSE 1', email: 'staff1@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
      5: { id: 5, full_name: 'Staff CSE 2', email: 'staff2@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
      6: { id: 6, full_name: 'Student Owner', email: 'stud1@t.edu', is_active: 1, role: 'Student', department_id: 10 },
      7: { id: 7, full_name: 'Student Other', email: 'stud2@t.edu', is_active: 1, role: 'Student', department_id: 10 }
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
      process.env.JWT_SECRET = origSecret;
      pool.query = origQuery;
    }
  }

  async function advanceToResolutionSubmitted(call, complaintId = 200) {
    assert.equal((await call(`/complaints/${complaintId}/admin-verify`, 'POST', 1, { decision: 'approved', remarks: 'Valid' })).status, 200);
    assert.equal((await call(`/complaints/${complaintId}/hod-verify`, 'POST', 2, { decision: 'approved', remarks: 'In scope' })).status, 200);
    assert.equal((await call(`/complaints/${complaintId}/assign`, 'POST', 2, { assigned_to: 4 })).status, 200);
    assert.equal((await call(`/complaints/${complaintId}/investigate`, 'POST', 4, { remarks: 'Started work' })).status, 200);
    const res = await call(`/complaints/${complaintId}/resolutions`, 'POST', 4, {
      resolution_description: 'Fixed issue in Cycle 1'
    });
    assert.equal(res.status, 201);
    return res.json.data.resolutionId;
  }

  test('Scenario A (Independent): Student dispute -> reopened -> Cycle 2 -> dual confirmation closes complaint', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      const res1 = await advanceToResolutionSubmitted(call);

      const dispute = await call(`/resolutions/${res1}/confirm`, 'POST', 6, {
        decision: 'disputed',
        remarks: 'Issue still persists in Lab 2'
      });
      assert.equal(dispute.status, 200);
      assert.equal(dispute.json.data.complaintStatus, 'reopened');
      assert.equal(dispute.json.data.resolutionStatus, 'disputed');
      assert.equal(dispute.json.data.isFinallyResolved, false);

      const reopenedProg = await call('/complaints/200/progress', 'GET', 6);
      assert.equal(reopenedProg.json.data.progressPercent, 50);

      // Cycle 2
      assert.equal((await call('/complaints/200/assign', 'POST', 2, { assigned_to: 5 })).status, 200);
      assert.equal((await call('/complaints/200/investigate', 'POST', 5, { remarks: 'Re-checking hardware' })).status, 200);
      const res2Call = await call('/complaints/200/resolutions', 'POST', 5, {
        resolution_description: 'Replaced unit in Lab 2'
      });
      assert.equal(res2Call.status, 201);
      const res2 = res2Call.json.data.resolutionId;
      assert.equal(state.resolutions[1].cycle_number, 2);

      const studAccept = await call(`/resolutions/${res2}/confirm`, 'POST', 6, { decision: 'accepted' });
      assert.equal(studAccept.status, 200);
      assert.equal(studAccept.json.data.isFinallyResolved, false);
      assert.equal(studAccept.json.data.awaitingRole, 'Department Head');

      const hodAccept = await call(`/resolutions/${res2}/confirm`, 'POST', 2, { decision: 'accepted' });
      assert.equal(hodAccept.status, 200);
      assert.equal(hodAccept.json.data.complaintStatus, 'closed');
      assert.equal(hodAccept.json.data.isFinallyResolved, true);
    });
  });

  test('Scenario B (Independent): Student accepts Cycle 1, HOD disputes -> Cycle 1 acceptance does not satisfy Cycle 2', async () => {
    const { dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      const res1 = await advanceToResolutionSubmitted(call);

      const stud1 = await call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'accepted' });
      assert.equal(stud1.status, 200);
      assert.equal(stud1.json.data.isFinallyResolved, false);
      assert.equal(stud1.json.data.awaitingRole, 'Department Head');

      const hodDispute = await call(`/resolutions/${res1}/confirm`, 'POST', 2, {
        decision: 'disputed',
        remarks: 'Missing lab inspection sign-off'
      });
      assert.equal(hodDispute.status, 200);
      assert.equal(hodDispute.json.data.complaintStatus, 'reopened');
      assert.equal(hodDispute.json.data.isFinallyResolved, false);

      // Cycle 2
      assert.equal((await call('/complaints/200/assign', 'POST', 2, { assigned_to: 4 })).status, 200);
      assert.equal((await call('/complaints/200/investigate', 'POST', 4, { remarks: 'Added sign-off' })).status, 200);
      const res2 = (
        await call('/complaints/200/resolutions', 'POST', 4, {
          resolution_description: 'Signed off after lab inspection'
        })
      ).json.data.resolutionId;

      // HOD accepts Cycle 2 first -> must still wait for Student (Cycle 1 Student accept does NOT carry over)
      const hod2 = await call(`/resolutions/${res2}/confirm`, 'POST', 2, { decision: 'accepted' });
      assert.equal(hod2.status, 200);
      assert.equal(hod2.json.data.isFinallyResolved, false);
      assert.equal(hod2.json.data.awaitingRole, 'Student');
      assert.equal((await call('/complaints/200/progress', 'GET', 6)).json.data.progressPercent, 90);

      // Student accepts Cycle 2 -> now closed
      const stud2 = await call(`/resolutions/${res2}/confirm`, 'POST', 6, { decision: 'accepted' });
      assert.equal(stud2.status, 200);
      assert.equal(stud2.json.data.complaintStatus, 'closed');
      assert.equal(stud2.json.data.isFinallyResolved, true);
      assert.equal((await call('/complaints/200/progress', 'GET', 6)).json.data.progressPercent, 100);
    });
  });

  test('Scenario C: Both confirmation orders (Student-first and HOD-first) reach closed 100%', async () => {
    // Order 1: Student first, HOD second
    {
      const { dbPool } = makeMockDb();
      const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });
      await withTestServer(orchestrator, async (call) => {
        const res1 = await advanceToResolutionSubmitted(call);
        const first = await call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'accepted' });
        assert.equal(first.status, 200);
        assert.equal(first.json.data.awaitingRole, 'Department Head');
        assert.equal(first.json.data.isFinallyResolved, false);

        const second = await call(`/resolutions/${res1}/confirm`, 'POST', 2, { decision: 'accepted' });
        assert.equal(second.status, 200);
        assert.equal(second.json.data.complaintStatus, 'closed');
        assert.equal(second.json.data.isFinallyResolved, true);
      });
    }

    // Order 2: HOD first, Student second
    {
      const { dbPool } = makeMockDb();
      const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });
      await withTestServer(orchestrator, async (call) => {
        const res1 = await advanceToResolutionSubmitted(call);
        const first = await call(`/resolutions/${res1}/confirm`, 'POST', 2, { decision: 'accepted' });
        assert.equal(first.status, 200);
        assert.equal(first.json.data.awaitingRole, 'Student');
        assert.equal(first.json.data.isFinallyResolved, false);

        const second = await call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'accepted' });
        assert.equal(second.status, 200);
        assert.equal(second.json.data.complaintStatus, 'closed');
        assert.equal(second.json.data.isFinallyResolved, true);
      });
    }
  });

  test('Concurrency & Idempotency: simultaneous dual accept, duplicates, stale expectedStatus, cross-cycle reuse', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      // Stale expectedStatus on admin-verify
      const staleAdmin = await call('/complaints/200/admin-verify', 'POST', 1, {
        decision: 'approved',
        expectedStatus: 'hod_verified'
      });
      assert.equal(staleAdmin.status, 409);

      const res1 = await advanceToResolutionSubmitted(call);

      // Duplicate resolution proposal while Cycle 1 is still submitted -> 400 (invalid transition from awaiting_verification)
      const dupProposal = await call('/complaints/200/resolutions', 'POST', 4, {
        resolution_description: 'Duplicate submission attempt'
      });
      assert.equal(dupProposal.status, 400);

      // Simultaneous Student + HOD acceptance
      const [rStudent, rHod] = await Promise.all([
        call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'accepted' }),
        call(`/resolutions/${res1}/confirm`, 'POST', 2, { decision: 'accepted' })
      ]);
      assert.equal(rStudent.status, 200);
      assert.equal(rHod.status, 200);
      assert.equal(state.complaint.status, 'closed');
      assert.ok(rStudent.json.data.isFinallyResolved || rHod.json.data.isFinallyResolved);

      // Duplicate Student or HOD accept after closure -> 409
      const dupStud = await call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'accepted' });
      const dupHod = await call(`/resolutions/${res1}/confirm`, 'POST', 2, { decision: 'accepted' });
      assert.equal(dupStud.status, 409);
      assert.equal(dupHod.status, 409);
    });

    // Repeated dispute & cross-cycle confirmation reuse rejected
    const { dbPool: dbPool2 } = makeMockDb();
    const orchestrator2 = new LifecycleOrchestratorService({ dbPool: dbPool2, env: { LIFECYCLE_V2_ENABLED: 'true' } });
    await withTestServer(orchestrator2, async (call) => {
      const res1 = await advanceToResolutionSubmitted(call);
      assert.equal(
        (await call(`/resolutions/${res1}/confirm`, 'POST', 6, { decision: 'disputed', remarks: 'Issue is still unresolved in lab' })).status,
        200
      );

      // Repeated dispute on already disputed resolution -> 409
      const repDispute = await call(`/resolutions/${res1}/confirm`, 'POST', 2, {
        decision: 'disputed',
        remarks: 'Also still unresolved in lab'
      });
      assert.equal(repDispute.status, 409);

      // Advance to Cycle 2
      assert.equal((await call('/complaints/200/assign', 'POST', 2, { assigned_to: 4 })).status, 200);
      assert.equal((await call('/complaints/200/investigate', 'POST', 4, { remarks: 'Rework' })).status, 200);
      await call('/complaints/200/resolutions', 'POST', 4, {
        resolution_description: 'Fixed in Cycle 2 cleanly'
      });

      // Attempting to confirm Cycle 1 resolution after Cycle 2 exists -> 409
      const crossCycle = await call(`/resolutions/${res1}/confirm`, 'POST', 2, { decision: 'accepted' });
      assert.equal(crossCycle.status, 409);
    });
  });

  test('Authorization & Privacy: ownership, staff assignment, HOD dept isolation, Admin-only triage, role-gated confirm', async () => {
    const { dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withTestServer(orchestrator, async (call) => {
      // Non-admin cannot admin-verify
      assert.equal((await call('/complaints/200/admin-verify', 'POST', 2, { decision: 'approved' })).status, 403);
      assert.equal((await call('/complaints/200/admin-verify', 'POST', 6, { decision: 'approved' })).status, 403);

      // Admin approves
      assert.equal((await call('/complaints/200/admin-verify', 'POST', 1, { decision: 'approved' })).status, 200);

      // Wrong-department HOD cannot hod-verify or view progress
      assert.equal((await call('/complaints/200/hod-verify', 'POST', 3, { decision: 'approved' })).status, 403);
      assert.equal((await call('/complaints/200/progress', 'GET', 3)).status, 403);

      // Non-owner Student cannot view progress (privacy-preserving 404)
      assert.equal((await call('/complaints/200/progress', 'GET', 7)).status, 404);

      // CSE HOD approves and assigns Staff 4
      assert.equal((await call('/complaints/200/hod-verify', 'POST', 2, { decision: 'approved' })).status, 200);
      assert.equal((await call('/complaints/200/assign', 'POST', 2, { assigned_to: 4 })).status, 200);

      // Unassigned Staff 5 cannot investigate or submit resolution
      assert.equal((await call('/complaints/200/investigate', 'POST', 5, { remarks: 'Hijack' })).status, 403);
      assert.equal((await call('/complaints/200/investigate', 'POST', 4, { remarks: 'Working' })).status, 200);
      assert.equal(
        (await call('/complaints/200/resolutions', 'POST', 5, { resolution_description: 'Hijack resolution attempt' })).status,
        403
      );

      const res1 = (
        await call('/complaints/200/resolutions', 'POST', 4, {
          resolution_description: 'Completed repair work'
        })
      ).json.data.resolutionId;

      // Non-owner Student 7 gets privacy-preserving 404; Admin 1 and Staff 4 get 403
      assert.equal((await call(`/resolutions/${res1}/confirm`, 'POST', 7, { decision: 'accepted' })).status, 404);
      assert.equal((await call(`/resolutions/${res1}/confirm`, 'POST', 1, { decision: 'accepted' })).status, 403);
      assert.equal((await call(`/resolutions/${res1}/confirm`, 'POST', 4, { decision: 'accepted' })).status, 403);
      // Wrong-department HOD 3 cannot confirm
      assert.equal((await call(`/resolutions/${res1}/confirm`, 'POST', 3, { decision: 'accepted' })).status, 403);
    });
  });

  test('Multi-Cycle Progress Policy: 0% rejected, Cycle 1 10-100%, Cycle 2/3 reopened 50-55-65-80-90-100%', () => {
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'rejected' } }).progressPercent, 0);
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'rejected' } }).isTerminal, true);

    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'submitted' } }).progressPercent, 10);
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'admin_verified' } }).progressPercent, 20);
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'hod_verified' } }).progressPercent, 35);
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'assigned' } }).progressPercent, 45);
    assert.equal(computeDeterministicLifecycleProgress({ complaint: { status: 'in_progress' } }).progressPercent, 60);
    assert.equal(
      computeDeterministicLifecycleProgress({
        complaint: { status: 'awaiting_verification' },
        resolutions: [{ id: 1, cycle_number: 1, status: 'submitted' }],
        activeVerifications: []
      }).progressPercent,
      80
    );
    assert.equal(
      computeDeterministicLifecycleProgress({
        complaint: { status: 'awaiting_verification' },
        resolutions: [{ id: 1, cycle_number: 1, status: 'submitted' }],
        activeVerifications: [{ verifier_role: 'Student', verification_status: 'accepted', is_legacy: false }]
      }).progressPercent,
      90
    );

    // Cycle 2 & 3 after reopen
    const cycle2Resolutions = [
      { id: 1, cycle_number: 1, status: 'disputed' },
      { id: 2, cycle_number: 2, status: 'submitted' }
    ];
    assert.equal(
      computeDeterministicLifecycleProgress({ complaint: { status: 'reopened' }, resolutions: [{ id: 1, cycle_number: 1, status: 'disputed' }] }).progressPercent,
      50
    );
    assert.equal(
      computeDeterministicLifecycleProgress({ complaint: { status: 'assigned' }, resolutions: [{ id: 1, cycle_number: 1, status: 'disputed' }] }).progressPercent,
      55
    );
    assert.equal(
      computeDeterministicLifecycleProgress({ complaint: { status: 'in_progress' }, resolutions: [{ id: 1, cycle_number: 1, status: 'disputed' }] }).progressPercent,
      65
    );
    assert.equal(
      computeDeterministicLifecycleProgress({ complaint: { status: 'awaiting_verification' }, resolutions: cycle2Resolutions, activeVerifications: [] }).progressPercent,
      80
    );
    assert.equal(
      computeDeterministicLifecycleProgress({
        complaint: { status: 'awaiting_verification' },
        resolutions: cycle2Resolutions,
        activeVerifications: [{ verifier_role: 'Department Head', verification_status: 'accepted', is_legacy: false }]
      }).progressPercent,
      90
    );
    const closedProg = computeDeterministicLifecycleProgress({
      complaint: { status: 'closed' },
      resolutions: [
        { id: 1, cycle_number: 1, status: 'disputed' },
        { id: 2, cycle_number: 2, status: 'disputed' },
        { id: 3, cycle_number: 3, status: 'accepted' }
      ],
      activeVerifications: [
        { verifier_role: 'Student', verification_status: 'accepted', is_legacy: false },
        { verifier_role: 'Department Head', verification_status: 'accepted', is_legacy: false }
      ]
    });
    assert.equal(closedProg.progressPercent, 100);
    assert.equal(closedProg.isTerminal, true);
    assert.equal(closedProg.totalCycles, 3);
    assert.equal(closedProg.disputedCycles, 2);
  });
});
