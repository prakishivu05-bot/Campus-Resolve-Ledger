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

describe('Task 44 — Complaint Lifecycle Service Integration (Mocked Only, Zero MySQL)', () => {
  const admin = { id: 1, role: 'Administrator' };
  const hodCse = { id: 2, role: 'Department Head', department_id: 10 };
  const hodEce = { id: 3, role: 'Department Head', department_id: 20 };
  const staffCse = { id: 4, role: 'Staff', department_id: 10 };
  const staffOther = { id: 5, role: 'Staff', department_id: 10 };
  const studentOwner = { id: 6, role: 'Student', department_id: 10 };
  const studentOther = { id: 7, role: 'Student', department_id: 10 };

  function makeStatefulMockDb() {
    const state = {
      complaint: {
        id: 100,
        student_id: 6,
        department_id: 10,
        status: 'submitted',
        current_assigned_to: null
      },
      resolutions: [],
      verifications: [],
      history: [],
      triageHistory: [],
      audits: [],
      commits: 0,
      rollbacks: 0
    };

    const conn = {
      beginTransaction: async () => {},
      commit: async () => { state.commits += 1; },
      rollback: async () => { state.rollbacks += 1; },
      release: () => {},
      query: async (sql, params = []) => {
        if (sql.includes('FROM complaints c') || sql.includes('FROM complaints WHERE id = ?')) {
          return [[{ ...state.complaint }]];
        }
        if (sql.includes('FROM departments WHERE id = ?')) {
          return [[{ id: 10, department_name: 'Computer Science and Engineering' }]];
        }
        if (sql.includes('FROM users u JOIN roles r')) {
          if (Number(params[0]) === 4) return [[{ id: 4, department_id: 10, role_name: 'Staff' }]];
          if (Number(params[0]) === 99) return [[{ id: 99, department_id: 20, role_name: 'Staff' }]];
          return [[]];
        }
        if (sql.includes('UPDATE complaints')) {
          state.complaint.status = params[0];
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO complaint_assignments')) {
          state.complaint.current_assigned_to = params[1];
          return [{ insertId: 1 }];
        }
        if (sql.includes('COALESCE(MAX(cycle_number), 0)')) {
          const max = state.resolutions.reduce((m, r) => Math.max(m, r.cycle_number), 0);
          return [[{ max_cycle: max }]];
        }
        if (sql.includes('INSERT INTO resolutions')) {
          const id = 500 + state.resolutions.length + 1;
          state.resolutions.push({
            id,
            complaint_id: params[0],
            cycle_number: params[1],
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
        if (sql.includes('INSERT INTO resolution_verifications')) {
          state.verifications.push({
            resolution_id: params[0],
            verified_by: params[1],
            verifier_role: params[2],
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
      }
    };

    return {
      state,
      dbPool: {
        getConnection: async () => conn,
        query: conn.query
      }
    };
  }

  test('feature gate defaults to disabled (503) and issues zero DB queries', async () => {
    let queried = false;
    const svc = new LifecycleOrchestratorService({
      dbPool: {
        getConnection: async () => { queried = true; },
        query: async () => { queried = true; }
      },
      env: { LIFECYCLE_V2_ENABLED: 'false' }
    });

    await assert.rejects(
      () => svc.verifyAsAdmin(100, { decision: 'approved', remarks: 'Valid' }, admin),
      (err) => err.status === 503 && err.message.includes('Migration 005')
    );
    await assert.rejects(
      () => svc.getProgress(100, studentOwner),
      (err) => err.status === 503
    );
    assert.equal(queried, false);
  });

  test('executes full 10-stage lifecycle with dual confirmation (no legacy Student-only closure)', async () => {
    const { state, dbPool } = makeStatefulMockDb();
    const svc = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    // 1. Admin genuineness verification
    const adminRes = await svc.verifyAsAdmin(100, { decision: 'approved', remarks: 'Genuine issue' }, admin);
    assert.equal(adminRes.status, 'admin_verified');

    // 2. HOD departmental verification
    const hodRes = await svc.verifyAsHod(100, { decision: 'approved', remarks: 'CSE lab issue' }, hodCse);
    assert.equal(hodRes.status, 'hod_verified');

    // 3. Assign to Staff
    const assignRes = await svc.assignComplaint(100, { assigned_to: 4, remarks: 'Please check' }, hodCse);
    assert.equal(assignRes.status, 'assigned');

    // 4. Staff starts investigation
    const invRes = await svc.startInvestigation(100, { remarks: 'Inspecting' }, staffCse);
    assert.equal(invRes.status, 'in_progress');

    // 5. Staff submits Cycle 1 resolution proposal
    const prop1 = await svc.submitResolutionProposal(100, { resolution_description: 'Replaced damaged cable and tested.' }, staffCse);
    assert.equal(prop1.cycleNumber, 1);
    assert.equal(prop1.status, 'awaiting_verification');

    // 6. Student confirms FIRST -> MUST NOT close complaint yet!
    const stuConfirm = await svc.confirmOrDisputeResolution(prop1.resolutionId, { decision: 'accepted', remarks: 'Works now' }, studentOwner);
    assert.equal(stuConfirm.isFinallyResolved, false);
    assert.equal(stuConfirm.complaintStatus, 'awaiting_verification');
    assert.equal(stuConfirm.awaitingRole, 'Department Head');

    const midProgress = await svc.getProgress(100, studentOwner);
    assert.equal(midProgress.progressPercent, 90);
    assert.equal(midProgress.confirmations.studentAccepted, true);
    assert.equal(midProgress.confirmations.hodAccepted, false);

    // Duplicate Student confirmation rejected (409)
    await assert.rejects(
      () => svc.confirmOrDisputeResolution(prop1.resolutionId, { decision: 'accepted' }, studentOwner),
      (err) => err.status === 409
    );

    // 7. HOD confirms SECOND -> NOW closes complaint!
    const hodConfirm = await svc.confirmOrDisputeResolution(prop1.resolutionId, { decision: 'accepted', remarks: 'Verified' }, hodCse);
    assert.equal(hodConfirm.isFinallyResolved, true);
    assert.equal(hodConfirm.complaintStatus, 'closed');
    assert.equal(hodConfirm.resolutionStatus, 'accepted');

    const finalProgress = await svc.getProgress(100, admin);
    assert.equal(finalProgress.progressPercent, 100);
    assert.equal(finalProgress.totalCycles, 1);
  });

  test('reopening by HOD preserves Cycle 1 history and requires Cycle 2 dual confirmation', async () => {
    const { state, dbPool } = makeStatefulMockDb();
    const svc = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await svc.verifyAsAdmin(100, { decision: 'approved' }, admin);
    await svc.verifyAsHod(100, { decision: 'approved' }, hodCse);
    await svc.assignComplaint(100, { assigned_to: 4 }, hodCse);
    await svc.startInvestigation(100, {}, staffCse);
    const prop1 = await svc.submitResolutionProposal(100, { resolution_description: 'Initial fix attempt for classroom.' }, staffCse);

    // Student accepts Cycle 1, then HOD disputes (requests further work)
    await svc.confirmOrDisputeResolution(prop1.resolutionId, { decision: 'accepted' }, studentOwner);
    const disputeRes = await svc.confirmOrDisputeResolution(prop1.resolutionId, { decision: 'disputed', remarks: 'Missing calibration test proof.' }, hodCse);
    assert.equal(disputeRes.complaintStatus, 'reopened');
    assert.equal(disputeRes.resolutionStatus, 'disputed');

    const reopenProg = await svc.getProgress(100, studentOwner);
    assert.equal(reopenProg.progressPercent, 50);
    assert.equal(reopenProg.disputedCycles, 1);

    // Staff re-investigates & proposes Cycle 2
    await svc.startInvestigation(100, { remarks: 'Re-testing' }, staffCse);
    const prop2 = await svc.submitResolutionProposal(100, { resolution_description: 'Completed calibration and uploaded verification.' }, staffCse);
    assert.equal(prop2.cycleNumber, 2);

    // Cycle 1 Student acceptance does NOT satisfy Cycle 2 -> HOD alone cannot close Cycle 2
    const hodCycle2 = await svc.confirmOrDisputeResolution(prop2.resolutionId, { decision: 'accepted' }, hodCse);
    assert.equal(hodCycle2.isFinallyResolved, false);
    assert.equal(hodCycle2.awaitingRole, 'Student');

    // Student confirms Cycle 2 -> closed
    const stuCycle2 = await svc.confirmOrDisputeResolution(prop2.resolutionId, { decision: 'accepted' }, studentOwner);
    assert.equal(stuCycle2.isFinallyResolved, true);
    assert.equal(stuCycle2.complaintStatus, 'closed');
    assert.equal(state.resolutions.length, 2);
  });

  test('enforces role boundaries, cross-dept HOD, unassigned Staff, cross-student isolation, missing reasons & ER_DUP_ENTRY concurrency', async () => {
    const { state, dbPool } = makeStatefulMockDb();
    const svc = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    // Missing rejection reason -> 400
    await assert.rejects(
      () => svc.verifyAsAdmin(100, { decision: 'rejected', remarks: 'no' }, admin),
      (err) => err.status === 400
    );

    await svc.verifyAsAdmin(100, { decision: 'approved' }, admin);

    // Cross-department HOD -> 403
    await assert.rejects(
      () => svc.verifyAsHod(100, { decision: 'approved' }, hodEce),
      (err) => err.status === 403
    );

    await svc.verifyAsHod(100, { decision: 'approved' }, hodCse);
    await svc.assignComplaint(100, { assigned_to: 4 }, hodCse);

    // Unassigned Staff -> 403
    await assert.rejects(
      () => svc.startInvestigation(100, {}, staffOther),
      (err) => err.status === 403
    );

    // Cross-student progress access -> 404
    await assert.rejects(
      () => svc.getProgress(100, studentOther),
      (err) => err.status === 404
    );

    // Concurrent ER_DUP_ENTRY mapped to 409 Conflict
    state.complaint.status = 'awaiting_verification';
    state.resolutions.push({ id: 599, complaint_id: 100, cycle_number: 1, status: 'submitted' });
    const dupPool = {
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: async (sql) => {
          if (sql.includes('FROM resolutions WHERE id = ?')) return [[{ id: 599, complaint_id: 100, cycle_number: 1, status: 'submitted' }]];
          if (sql.includes('FROM complaints WHERE id = ?')) return [[{ ...state.complaint }]];
          if (sql.includes('FROM resolution_verifications')) return [[]];
          if (sql.includes('INSERT INTO resolution_verifications')) {
            const err = new Error('Duplicate entry');
            err.code = 'ER_DUP_ENTRY';
            err.errno = 1062;
            throw err;
          }
          return [[]];
        }
      })
    };
    const dupSvc = new LifecycleOrchestratorService({ dbPool: dupPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });
    await assert.rejects(
      () => dupSvc.confirmOrDisputeResolution(599, { decision: 'accepted' }, studentOwner),
      (err) => err.status === 409
    );
  });

  test('HTTP /api/lifecycle routes enforce authenticate, authorizeRoles, and feature gate', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task44_lifecycle_route_secret_32_chars_long!';
    pool.query = async () => [[{ id: 6, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 10, department_name: 'CSE' }]];

    const app = express();
    app.use(express.json());
    const disabledSvc = new LifecycleOrchestratorService({ env: { LIFECYCLE_V2_ENABLED: 'false' } });
    app.use('/api/lifecycle', createLifecycleV2Router({ orchestrator: disabledSvc }));
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const studentToken = signToken({ userId: 6, roleName: 'Student' });

    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/api/lifecycle/complaints/100/progress`);
      assert.equal(unauth.status, 401);

      // Student cannot call admin-verify -> 403
      const forbidden = await fetch(`http://127.0.0.1:${port}/api/lifecycle/complaints/100/admin-verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${studentToken}` },
        body: JSON.stringify({ decision: 'approved' })
      });
      assert.equal(forbidden.status, 403);

      // Feature gate disabled -> 503
      const disabled = await fetch(`http://127.0.0.1:${port}/api/lifecycle/complaints/100/progress`, {
        headers: { Authorization: `Bearer ${studentToken}` }
      });
      assert.equal(disabled.status, 503);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      pool.query = origQuery;
      process.env.JWT_SECRET = origSecret;
    }
  });
});
