/**
 * Idempotent, ordered shutdown helper for audit harnesses and scripts.
 * Shutdown order:
 *   1. Stop scheduler timers & await any in-flight ticks
 *   2. Stop accepting new HTTP connections & await server.close()
 *   3. Close MySQL pool only after all scheduler/HTTP/DB work completes
 *
 * Guarded against double-close so repeated invocations are safe no-ops.
 */
export function createAuditShutdown({ server = null, dbPool = null, stopScheduler = null } = {}) {
  let shutdownPromise = null;

  return async function shutdown() {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    shutdownPromise = (async () => {
      if (typeof stopScheduler === 'function') {
        await stopScheduler();
      }

      if (server) {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (!settled) {
              settled = true;
              resolve();
            }
          };
          try {
            server.close(() => finish());
            if (typeof server.closeIdleConnections === 'function') {
              server.closeIdleConnections();
            }
            if (typeof server.closeAllConnections === 'function') {
              server.closeAllConnections();
            }
          } catch {
            finish();
          }
        });
      }

      if (dbPool && typeof dbPool.end === 'function') {
        await dbPool.end();
      }
    })();

    return shutdownPromise;
  };
}
