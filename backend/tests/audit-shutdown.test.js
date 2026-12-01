import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createAuditShutdown } from '../src/utils/audit-shutdown.js';

describe('Task 20.3C — Audit Harness Shutdown Lifecycle Tests', () => {
  test('executes shutdown in strict order: scheduler -> server -> pool', async () => {
    const order = [];
    const shutdown = createAuditShutdown({
      stopScheduler: async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push('scheduler_stopped');
      },
      server: {
        close: (cb) => {
          setTimeout(() => {
            order.push('server_closed');
            cb();
          }, 20);
        },
        closeIdleConnections: () => order.push('idle_closed'),
        closeAllConnections: () => order.push('all_closed')
      },
      dbPool: {
        end: async () => {
          order.push('pool_ended');
        }
      }
    });

    await shutdown();
    assert.deepEqual(order, [
      'scheduler_stopped',
      'idle_closed',
      'all_closed',
      'server_closed',
      'pool_ended'
    ]);
  });

  test('awaits in-flight scheduler work before closing pool', async () => {
    let inFlightFinished = false;
    let poolEndedAfterInFlight = false;

    const shutdown = createAuditShutdown({
      stopScheduler: async () => {
        await new Promise((r) => setTimeout(r, 30));
        inFlightFinished = true;
      },
      dbPool: {
        end: async () => {
          poolEndedAfterInFlight = inFlightFinished;
        }
      }
    });

    await shutdown();
    assert.equal(inFlightFinished, true);
    assert.equal(poolEndedAfterInFlight, true);
  });

  test('repeated cleanup calls are idempotent and never cause double-close', async () => {
    let stopCount = 0;
    let serverCloseCount = 0;
    let poolEndCount = 0;

    const shutdown = createAuditShutdown({
      stopScheduler: async () => { stopCount += 1; },
      server: {
        close: (cb) => {
          serverCloseCount += 1;
          cb();
        }
      },
      dbPool: {
        end: async () => { poolEndCount += 1; }
      }
    });

    await Promise.all([shutdown(), shutdown(), shutdown()]);
    await shutdown();

    assert.equal(stopCount, 1);
    assert.equal(serverCloseCount, 1);
    assert.equal(poolEndCount, 1);
  });

  test('cleanup runs cleanly in try/finally after both success and failure paths', async () => {
    let cleanedOnSuccess = false;
    let cleanedOnFailure = false;

    // Success path
    try {
      // simulated audit success
    } finally {
      await createAuditShutdown({
        dbPool: { end: async () => { cleanedOnSuccess = true; } }
      })();
    }

    // Failure path
    let caught = false;
    try {
      try {
        throw new Error('Simulated audit failure');
      } finally {
        await createAuditShutdown({
          dbPool: { end: async () => { cleanedOnFailure = true; } }
        })();
      }
    } catch {
      caught = true;
    }

    assert.equal(cleanedOnSuccess, true);
    assert.equal(cleanedOnFailure, true);
    assert.equal(caught, true);
  });
});
