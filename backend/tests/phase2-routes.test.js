import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import pool from '../src/config/database.js';
import { signToken } from '../src/utils/jwt.js';
import { createPhase2Router } from '../src/routes/phase2.routes.js';
import { ExternalRoutingService } from '../src/services/external-routing.service.js';
import { ReopenDisputeService } from '../src/services/reopen-dispute.service.js';
import { DelayJustificationService } from '../src/services/delay-justification.service.js';
import { errorHandler } from '../src/middleware/error-handler.js';

describe('Phase 2 HTTP Route-Level Authorization Tests', () => {
  let server;
  let baseUrl;
  const originalSecret = process.env.JWT_SECRET;
  const originalPoolQuery = pool.query;

  const mockUsers = {
    10: { id: 10, full_name: 'Confidential Reporter', role: 'Student', is_active: 1, approval_status: 'approved', department_id: 2 },
    11: { id: 11, full_name: 'Other Student', role: 'Student', is_active: 1, approval_status: 'approved', department_id: 2 },
    20: { id: 20, full_name: 'Same Dept HOD', role: 'HOD', is_active: 1, approval_status: 'approved', department_id: 2 },
    21: { id: 21, full_name: 'Other Dept HOD', role: 'HOD', is_active: 1, approval_status: 'approved', department_id: 9 },
    31: { id: 31, full_name: 'Assigned Faculty', role: 'Faculty', is_active: 1, approval_status: 'approved', department_id: 2 },
    32: { id: 32, full_name: 'Unassigned Faculty', role: 'Faculty', is_active: 1, approval_status: 'approved', department_id: 2 },
    40: { id: 40, full_name: 'Faculty Admin', role: 'Faculty Admin', is_active: 1, approval_status: 'approved', department_id: null },
    50: { id: 50, full_name: 'Management User', role: 'Management', is_active: 1, approval_status: 'approved', department_id: null },
    60: { id: 60, full_name: 'System Admin', role: 'System Admin', is_active: 1, approval_status: 'approved', department_id: null }
  };

  const mockDbPool = {
    query: async (sql) => {
      if (sql.includes('FROM complaints c')) {
        return [[{
          id: 500,
          student_id: 10,
          reporter_user_id: 10,
          department_id: 2,
          is_confidential: 1,
          current_assigned_to: 31
        }]];
      }
      if (sql.includes('FROM external_referrals er')) {
        return [[{
          id: 71,
          complaint_id: 500,
          department_name: 'Exam Department',
          referral_status: 'referred'
        }]];
      }
      if (sql.includes('FROM complaint_reopen_cycles rc')) {
        return [[{
          id: 81,
          complaint_id: 500,
          cycle_number: 1,
          reopened_by: 10,
          reopened_by_name: 'Confidential Reporter',
          reopen_reason: 'Issue persists in lab',
          admin_decision: 'pending'
        }]];
      }
      if (sql.includes('FROM deadline_delay_justifications')) {
        return [[{
          id: 91,
          complaint_id: 500,
          delay_reason: 'Vendor parts delayed in transit',
          submitted_by_name: 'HOD CSE'
        }]];
      }
      return [[]];
    }
  };

  function tokenFor(userId) {
    const u = mockUsers[userId];
    return signToken({ userId: u.id, role: u.role, department_id: u.department_id });
  }

  before(async () => {
    process.env.JWT_SECRET = 'phase2-routes-test-secret-32-chars-min!';
    pool.query = async (sql, params = []) => {
      if (sql.includes('FROM users u')) {
        const u = mockUsers[params[0]];
        return u ? [[u]] : [[]];
      }
      if (sql.includes('FROM deadline_delay_justifications')) {
        return [[{
          id: 91,
          complaint_id: 500,
          delay_reason: 'Vendor parts delayed in transit',
          submitted_by_name: 'HOD CSE'
        }]];
      }
      return [[]];
    };

    const app = express();
    app.use(express.json());
    app.use(
      '/api/phase2',
      createPhase2Router({
        externalRouting: new ExternalRoutingService(mockDbPool),
        reopenDispute: new ReopenDisputeService(mockDbPool),
        delayJustification: new DelayJustificationService(mockDbPool)
      })
    );
    app.use(errorHandler);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        resolve();
      });
    });
  });

  after(async () => {
    process.env.JWT_SECRET = originalSecret;
    pool.query = originalPoolQuery;
    await new Promise((resolve) => server.close(resolve));
  });

  test('GET /api/phase2/complaints/:id/referrals enforces 401, 404 isolation, and 200 authorized access', async () => {
    const unauth = await fetch(`${baseUrl}/api/phase2/complaints/500/referrals`);
    assert.equal(unauth.status, 401);

    for (const deniedId of [11, 32, 21]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/referrals`, {
        headers: { Authorization: `Bearer ${tokenFor(deniedId)}` }
      });
      assert.equal(res.status, 404, `User ${deniedId} should receive 404`);
    }

    for (const allowedId of [10, 31, 20, 40]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/referrals`, {
        headers: { Authorization: `Bearer ${tokenFor(allowedId)}` }
      });
      assert.equal(res.status, 200, `User ${allowedId} should receive 200`);
      const json = await res.json();
      assert.equal(json.data.referrals.length, 1);
      assert.equal(json.data.referrals[0].department_name, 'Exam Department');
    }
  });

  test('GET /api/phase2/complaints/:id/reopen-cycles enforces 401, 404 isolation, and confidential identity masking', async () => {
    const unauth = await fetch(`${baseUrl}/api/phase2/complaints/500/reopen-cycles`);
    assert.equal(unauth.status, 401);

    for (const deniedId of [11, 32, 21]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/reopen-cycles`, {
        headers: { Authorization: `Bearer ${tokenFor(deniedId)}` }
      });
      assert.equal(res.status, 404, `User ${deniedId} should receive 404`);
    }

    // Authorized to see reporter identity: owner Student, Management, System Admin
    for (const idWithIdentity of [10, 50, 60]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/reopen-cycles`, {
        headers: { Authorization: `Bearer ${tokenFor(idWithIdentity)}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.cycles[0].reopened_by, 10);
      assert.equal(json.data.cycles[0].reopened_by_name, 'Confidential Reporter');
    }

    // Authorized to view cycles but NOT confidential reporter identity: same-dept HOD, Assigned Faculty, Faculty Admin
    for (const maskedId of [20, 31, 40]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/reopen-cycles`, {
        headers: { Authorization: `Bearer ${tokenFor(maskedId)}` }
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.cycles[0].reopened_by, null);
      assert.equal(json.data.cycles[0].reopened_by_name, 'Confidential Reporter');
      assert.equal(json.data.cycles[0].reopen_reason, 'Issue persists in lab');
    }
  });

  test('GET /api/phase2/complaints/:id/delay-justifications enforces 401, 404 isolation, and 200 authorized access', async () => {
    const unauth = await fetch(`${baseUrl}/api/phase2/complaints/500/delay-justifications`);
    assert.equal(unauth.status, 401);

    for (const deniedId of [11, 32, 21]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/delay-justifications`, {
        headers: { Authorization: `Bearer ${tokenFor(deniedId)}` }
      });
      assert.equal(res.status, 404, `User ${deniedId} should receive 404`);
    }

    for (const allowedId of [10, 31, 20, 40, 50, 60]) {
      const res = await fetch(`${baseUrl}/api/phase2/complaints/500/delay-justifications`, {
        headers: { Authorization: `Bearer ${tokenFor(allowedId)}` }
      });
      assert.equal(res.status, 200, `User ${allowedId} should receive 200`);
      const json = await res.json();
      assert.equal(json.data.justifications.length, 1);
      assert.equal(json.data.justifications[0].delay_reason, 'Vendor parts delayed in transit');
    }
  });
});
