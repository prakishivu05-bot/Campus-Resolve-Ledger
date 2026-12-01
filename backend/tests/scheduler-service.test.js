import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadEscalationPolicy } from '../src/config/escalation-policy.js';
import { SchedulerService } from '../src/services/scheduler.service.js';

describe('Task 20.2 — Policy Config & Scheduler Service Unit Tests', () => {
  test('loadEscalationPolicy returns approved defaults when env vars omitted', () => {
    const policy = loadEscalationPolicy({});
    assert.equal(policy.SCHEDULER_INTERVAL_MS, 60000);
    assert.equal(policy.REMINDER_DEADLINE_HOURS, 24);
    assert.equal(policy.REMINDER_EXTENSION_HOURS, 24);
    assert.equal(policy.REMINDER_VERIFICATION_HOURS, 48);
    assert.equal(policy.ESCALATION_LEVEL2_HOURS, 24);
    assert.equal(policy.DISABLE_SCHEDULER, false);
  });

  test('loadEscalationPolicy rejects 0, negative, or non-numeric values', () => {
    assert.throws(() => loadEscalationPolicy({ REMINDER_DEADLINE_HOURS: '0' }), /positive integer|>= 1/);
    assert.throws(() => loadEscalationPolicy({ REMINDER_EXTENSION_HOURS: '-5' }), /positive integer/);
    assert.throws(() => loadEscalationPolicy({ SCHEDULER_INTERVAL_MS: '500' }), />= 1000/);
    assert.throws(() => loadEscalationPolicy({ ESCALATION_LEVEL2_HOURS: 'abc' }), /positive integer/);
  });

  test('runSchedulerTick skips cleanly when advisory lock is held by another instance', async () => {
    let released = false;
    const mockPool = {
      getConnection: async () => ({
        query: async (sql) => {
          if (sql.includes('GET_LOCK')) return [[{ acquired: 0 }]];
          if (sql.includes('RELEASE_LOCK')) {
            released = true;
            return [[{ released: 1 }]];
          }
          return [[]];
        },
        release: () => {}
      })
    };

    const summary = await SchedulerService.runSchedulerTick(mockPool, loadEscalationPolicy({}));
    assert.equal(summary.acquired, false);
    assert.equal(released, false);
  });

  test('runSchedulerTick acquires lock on single connection and releases in finally even on error', async () => {
    const events = [];
    const lockConn = {
      query: async (sql) => {
        if (sql.includes('GET_LOCK')) {
          events.push('GET_LOCK');
          return [[{ acquired: 1 }]];
        }
        if (sql.includes('RELEASE_LOCK')) {
          events.push('RELEASE_LOCK');
          return [[{ released: 1 }]];
        }
        return [[]];
      },
      release: () => { events.push('RELEASE_CONN'); }
    };

    const mockPool = {
      getConnection: async () => lockConn,
      query: async () => { throw new Error('Simulated DB query failure'); }
    };

    const summary = await SchedulerService.runSchedulerTick(mockPool, loadEscalationPolicy({}));
    assert.equal(summary.acquired, true);
    assert.equal(summary.failures, 1);
    assert.deepEqual(events, ['GET_LOCK', 'RELEASE_LOCK', 'RELEASE_CONN']);
  });

  test('_dispatchReminderAtomic skips silently on ER_DUP_ENTRY without inserting notification', async () => {
    let notifInserted = false;
    const mockConn = {
      query: async (sql) => {
        if (sql.includes('INSERT INTO reminder_dispatches')) {
          const err = new Error('Duplicate');
          err.code = 'ER_DUP_ENTRY';
          throw err;
        }
        if (sql.includes('INSERT INTO notifications')) notifInserted = true;
        return [[]];
      }
    };

    const ok = await SchedulerService._dispatchReminderAtomic(mockConn, {
      reminderType: 'deadline_reminder_approaching',
      entityType: 'commitment',
      entityId: 10,
      referenceAt: '2026-11-28 12:00:00',
      recipientUserId: 2,
      complaintId: 1,
      commitmentId: 10,
      title: 'Test',
      message: 'Test msg'
    });

    assert.equal(ok, false);
    assert.equal(notifInserted, false);
  });

  test('startScheduler respects DISABLE_SCHEDULER=true and stopScheduler awaits in-flight tick', async () => {
    process.env.DISABLE_SCHEDULER = 'true';
    const started = SchedulerService.startScheduler({});
    assert.equal(started, false);
    delete process.env.DISABLE_SCHEDULER;

    let resolved = false;
    SchedulerService._inFlightPromise = new Promise((r) => setTimeout(() => { resolved = true; r(); }, 40));
    await SchedulerService.stopScheduler();
    assert.equal(resolved, true);
  });

  test('_notifyReassignedOverdueCommitments notifies newly assigned Staff once without creating duplicate escalations', async () => {
    const dispatchedPayloads = [];
    let escalationInserted = false;
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        if (sql.includes('FOR UPDATE SKIP LOCKED')) {
          return [[{ id: 77, status: 'overdue', current_deadline: '2026-11-28 09:00:00' }]];
        }
        if (sql.includes('INSERT INTO reminder_dispatches')) {
          dispatchedPayloads.push(params);
          return [{ insertId: 1 }];
        }
        if (sql.includes('INSERT INTO notifications')) return [{ insertId: 10 }];
        if (sql.includes('INSERT INTO audit_logs')) return [{ insertId: 20 }];
        if (sql.includes('INSERT INTO escalations')) {
          escalationInserted = true;
          return [{ insertId: 1 }];
        }
        return [[]];
      }
    };
    const mockPool = {
      query: async () => [[{
        commitment_id: 77,
        complaint_id: 88,
        current_deadline: '2026-11-28 09:00:00',
        complaint_code: 'CMP-88',
        current_assignee_id: 42
      }]],
      getConnection: async () => mockConn
    };

    const summary = { dispatchedReminders: 0, failures: 0 };
    await SchedulerService._notifyReassignedOverdueCommitments(mockPool, summary);

    assert.equal(summary.dispatchedReminders, 1);
    assert.equal(summary.failures, 0);
    assert.equal(escalationInserted, false);
    assert.equal(dispatchedPayloads[0][0], 'commitment_overdue');
    assert.equal(dispatchedPayloads[0][4], 42);
  });

  test('runSchedulerTick with scope excludes pre-existing commitments (34-37) and skips empty R2/R3 scopes', async () => {
    const executedQueries = [];
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        executedQueries.push({ sql, params });
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.includes('RELEASE_LOCK')) return [[{ released: 1 }]];
        return [[]];
      }
    };
    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql, params) => {
        executedQueries.push({ sql, params });
        return [[]];
      }
    };

    const summary = await SchedulerService.runSchedulerTick(mockPool, loadEscalationPolicy({}), {
      commitmentIds: [999],
      extensionIds: [],
      resolutionIds: []
    });

    assert.equal(summary.acquired, true);
    assert.equal(summary.failures, 0);

    // Verify R2 (deadline_extensions) and R3 (resolutions) were skipped completely
    assert.equal(executedQueries.some((q) => q.sql.includes('FROM deadline_extensions')), false);
    assert.equal(executedQueries.some((q) => q.sql.includes('FROM resolutions')), false);

    // Verify commitment queries strictly include AND cm.id IN (?) with [999] (never 34, 35, 36, 37)
    const cmQueries = executedQueries.filter((q) => q.sql.includes('FROM commitments cm'));
    assert.ok(cmQueries.length >= 2);
    for (const q of cmQueries) {
      assert.ok(q.sql.includes('AND cm.id IN (?)'));
      assert.deepEqual(q.params[q.params.length - 1], [999]);
    }
  });

  test('_processR1ApproachingDeadlines dispatches once and deduplicates on repeat tick without overdue transition', async () => {
    let dupAttempt = 0;
    const insertedNotifs = [];
    const deadline = new Date('2026-11-29T10:00:00Z');
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        if (sql.includes('FOR UPDATE SKIP LOCKED')) {
          return [[{ id: 701, status: 'active', current_deadline: deadline, complaint_id: 801, responsible_user_id: 22 }]];
        }
        if (sql.includes('INSERT INTO reminder_dispatches')) {
          dupAttempt += 1;
          if (dupAttempt > 1) {
            const err = new Error('Duplicate entry');
            err.code = 'ER_DUP_ENTRY';
            throw err;
          }
          return [{ insertId: 1 }];
        }
        if (sql.includes('INSERT INTO notifications')) {
          insertedNotifs.push(params);
          return [{ insertId: 10 }];
        }
        return [{ insertId: 1 }];
      }
    };
    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql) => {
        if (sql.includes('FROM commitments cm')) {
          return [[{ commitment_id: 701, complaint_id: 801, current_deadline: deadline, complaint_code: 'CMP-701', recipient_user_id: 22 }]];
        }
        return [[]];
      }
    };

    const policy = loadEscalationPolicy({});
    const summary1 = { eligibleReminders: 0, dispatchedReminders: 0, failures: 0 };
    await SchedulerService._processR1ApproachingDeadlines(mockPool, policy, summary1, { commitmentIds: [701] });
    assert.equal(summary1.eligibleReminders, 1);
    assert.equal(summary1.dispatchedReminders, 1);
    assert.equal(insertedNotifs.length, 1);

    const summary2 = { eligibleReminders: 0, dispatchedReminders: 0, failures: 0 };
    await SchedulerService._processR1ApproachingDeadlines(mockPool, policy, summary2, { commitmentIds: [701] });
    assert.equal(summary2.dispatchedReminders, 0);
    assert.equal(insertedNotifs.length, 1);
  });

  test('_processE2Level2Escalations only escalates open L1s (acknowledged L1s are skipped/paused)', async () => {
    const queries = [];
    const mockConn = {
      beginTransaction: async () => {},
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('FOR UPDATE SKIP LOCKED')) {
          return [[{ id: 901, status: 'open', commitment_status: 'overdue' }]];
        }
        if (sql.includes("WHERE r.role_name = 'Administrator'")) {
          return [[{ id: 1 }, { id: 2 }]];
        }
        if (sql.includes('INSERT INTO escalations')) {
          return [{ insertId: 902 }];
        }
        return [{ insertId: 1 }];
      }
    };
    const mockPool = {
      getConnection: async () => mockConn,
      query: async (sql) => {
        queries.push({ sql });
        if (sql.includes('FROM escalations e')) {
          // Query enforces e.status = 'open'; return only open L1
          return [[{ l1_escalation_id: 901, commitment_id: 501, complaint_id: 601, complaint_code: 'CMP-501' }]];
        }
        return [[]];
      }
    };

    const summary = { escalationsCreated: 0, failures: 0 };
    await SchedulerService._processE2Level2Escalations(mockPool, loadEscalationPolicy({}), summary, { commitmentIds: [501] });

    const candidateQuery = queries.find((q) => q.sql.includes('FROM escalations e') && q.sql.includes('DATE_SUB'));
    assert.ok(candidateQuery.sql.includes("e.status = 'open'"), 'E2 must only target open L1 escalations');
    assert.equal(summary.escalationsCreated, 1);
    const notifInserts = queries.filter((q) => q.sql.includes('INSERT INTO notifications'));
    assert.equal(notifInserts.length, 2, 'All active Administrators notified on E2');
  });

  test('_resolveDepartmentRecipients falls back to active Administrators when department has no active HOD', async () => {
    const mockConn = {
      query: async (sql) => {
        if (sql.includes('FROM departments d')) {
          return [[{ department_head_id: null, hod_active: null }]];
        }
        if (sql.includes("WHERE r.role_name = 'Administrator'")) {
          return [[{ id: 5 }, { id: 9 }]];
        }
        return [[]];
      }
    };

    const res = await SchedulerService._resolveDepartmentRecipients(mockConn, 77);
    assert.equal(res.usedFallback, true);
    assert.deepEqual(res.recipientIds, [5, 9]);
  });
});
