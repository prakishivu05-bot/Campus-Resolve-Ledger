import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cleanupAuditFixtures } from '../src/utils/audit-cleanup.js';
import { SchedulerService } from '../src/services/scheduler.service.js';
import { loadEscalationPolicy } from '../src/config/escalation-policy.js';

describe('Task 20.3E — Audit Isolation & Cleanup Dependency Tests', () => {
  test('cleanupAuditFixtures deletes strictly by exact recorded IDs and runTag in FK order', async () => {
    const queries = [];
    const mockPool = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT id FROM escalations')) {
          return [[{ id: 901 }]];
        }
        return [{ affectedRows: 1 }];
      }
    };

    await cleanupAuditFixtures(mockPool, {
      runTag: 'T20_RUN_A',
      deptName: 'T20 Dept T20_RUN_A',
      complaintCodes: ['T20-E1-T20_RUN_A'],
      createdEscalationIds: [901],
      createdExtensionIds: [801],
      createdResolutionIds: [701],
      createdCommitmentIds: [601],
      createdComplaintIds: [501],
      createdUserIds: [401, 402],
      createdDeptIds: [301]
    });

    // Verify no broad DELETE without exact IDs
    const deleteQueries = queries.filter((q) => q.sql.startsWith('DELETE'));
    assert.ok(deleteQueries.length >= 10);
    for (const q of deleteQueries) {
      assert.ok(q.sql.includes('IN (?)'), `DELETE missing IN (?): ${q.sql}`);
    }

    // Verify FK dependency order: reminder_dispatches -> escalations -> extensions/resolutions -> commitments -> complaints -> users -> departments
    const idx = (substr) => queries.findIndex((q) => q.sql.includes(substr));
    assert.ok(idx('DELETE FROM reminder_dispatches') < idx('DELETE FROM escalations'));
    assert.ok(idx('DELETE FROM escalations') < idx('DELETE FROM commitments'));
    assert.ok(idx('DELETE FROM deadline_extensions') < idx('DELETE FROM commitments'));
    assert.ok(idx('DELETE FROM resolutions') < idx('DELETE FROM complaints'));
    assert.ok(idx('DELETE FROM commitments') < idx('DELETE FROM complaints'));
    assert.ok(idx('DELETE FROM complaints') < idx('DELETE FROM users'));
    assert.ok(idx('UPDATE departments SET department_head_id = NULL') < idx('DELETE FROM users'));
    assert.ok(idx('DELETE FROM users') < idx('DELETE FROM departments'));

    // Verify ownership tags enforced on complaints, users, departments
    const compDel = queries.find((q) => q.sql.includes('DELETE FROM complaints'));
    assert.deepEqual(compDel.params, [[501], ['T20-E1-T20_RUN_A']]);
    const userDel = queries.find((q) => q.sql.includes('DELETE FROM users'));
    assert.deepEqual(userDel.params, [[401, 402], '%T20_RUN_A@audit.test']);
    const deptDel = queries.find((q) => q.sql.includes('DELETE FROM departments'));
    assert.deepEqual(deptDel.params, [[301], 'T20 Dept T20_RUN_A']);
  });

  test('two audit runs with different runTags only target their own recorded IDs', async () => {
    const runADeletes = [];
    const runBDeletes = [];

    const makePool = (log) => ({
      query: async (sql, params) => {
        if (sql.includes('SELECT id FROM escalations')) return [[]];
        if (sql.startsWith('DELETE')) log.push({ sql, params });
        return [{ affectedRows: 1 }];
      }
    });

    await cleanupAuditFixtures(makePool(runADeletes), {
      runTag: 'RUN_A',
      deptName: 'T20 Dept RUN_A',
      complaintCodes: ['T20-RUN_A'],
      createdCommitmentIds: [1001],
      createdComplaintIds: [2001],
      createdUserIds: [3001],
      createdDeptIds: [4001]
    });

    await cleanupAuditFixtures(makePool(runBDeletes), {
      runTag: 'RUN_B',
      deptName: 'T20 Dept RUN_B',
      complaintCodes: ['T20-RUN_B'],
      createdCommitmentIds: [1002],
      createdComplaintIds: [2002],
      createdUserIds: [3002],
      createdDeptIds: [4002]
    });

    assert.equal(JSON.stringify(runADeletes).includes('1002'), false);
    assert.equal(JSON.stringify(runBDeletes).includes('1001'), false);
  });

  test('scoped R2 and R3 scheduler queries restrict strictly to audit extensionIds and resolutionIds', async () => {
    const executed = [];
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        executed.push({ sql, params });
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
        return [[]];
      }
    };
    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql, params) => {
        executed.push({ sql, params });
        return [[]];
      }
    };

    await SchedulerService.runSchedulerTick(mockPool, loadEscalationPolicy({}), {
      commitmentIds: [],
      extensionIds: [888],
      resolutionIds: [777]
    });

    const extQ = executed.find((q) => q.sql.includes('FROM deadline_extensions de'));
    const resQ = executed.find((q) => q.sql.includes('FROM resolutions r'));
    assert.ok(extQ.sql.includes('AND de.id IN (?)'));
    assert.deepEqual(extQ.params[extQ.params.length - 1], [888]);
    assert.ok(resQ.sql.includes('AND r.id IN (?)'));
    assert.deepEqual(resQ.params[resQ.params.length - 1], [777]);
  });

  test('cleanup failure does not mask original audit failure', async () => {
    const failingPool = {
      query: async () => {
        throw new Error('Cleanup DB error');
      }
    };

    let originalErr = null;
    let cleanupErr = null;
    try {
      try {
        throw new Error('Original audit assertion failure');
      } finally {
        try {
          await cleanupAuditFixtures(failingPool, { createdCommitmentIds: [999] });
        } catch (err) {
          cleanupErr = err;
        }
      }
    } catch (err) {
      originalErr = err;
    }

    assert.equal(originalErr?.message, 'Original audit assertion failure');
    assert.equal(cleanupErr?.message, 'Cleanup DB error');
  });

  test('cleanupAuditFixtures supports multiple deptNames and cleans entity audit_logs in FK order', async () => {
    const queries = [];
    const mockPool = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('SELECT id FROM escalations')) return [[]];
        return [{ affectedRows: 1 }];
      }
    };

    await cleanupAuditFixtures(mockPool, {
      runTag: 'T20_MULTI',
      deptNames: ['T20 Dept1', 'T20 Dept2'],
      complaintCodes: ['T20-C1'],
      createdComplaintIds: [501],
      createdUserIds: [401, 402],
      createdDeptIds: [301, 302]
    });

    const deptUpdate = queries.find((q) => q.sql.includes('UPDATE departments SET department_head_id = NULL'));
    assert.ok(deptUpdate.sql.includes('department_name IN (?)'));
    assert.deepEqual(deptUpdate.params, [[301, 302], ['T20 Dept1', 'T20 Dept2']]);

    const deptDelete = queries.find((q) => q.sql.includes('DELETE FROM departments'));
    assert.ok(deptDelete.sql.includes('department_name IN (?)'));
    assert.deepEqual(deptDelete.params, [[301, 302], ['T20 Dept1', 'T20 Dept2']]);

    const compAuditDel = queries.find((q) => q.sql.includes("entity_type = 'complaint'"));
    const userAuditDel = queries.find((q) => q.sql.includes("entity_type = 'user'"));
    const deptAuditDel = queries.find((q) => q.sql.includes("entity_type = 'department'"));
    assert.ok(compAuditDel && userAuditDel && deptAuditDel);
  });
});
