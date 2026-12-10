import app from './app.js';
import dotenv from 'dotenv';
import { getJwtSecret } from './utils/jwt.js';
import { loadEscalationPolicy } from './config/escalation-policy.js';
import { SchedulerService } from './services/scheduler.service.js';
import pool from './config/database.js';

dotenv.config();

// Verify critical security & policy configuration on server startup
try {
  getJwtSecret();
  loadEscalationPolicy();
} catch (secError) {
  console.error(`[Server Startup Fatal] ${secError.message}`);
  process.exit(1);
}

const PORT = parseInt(process.env.PORT, 10) || 5000;
const HOST = '0.0.0.0';
const NODE_ENV = process.env.NODE_ENV || 'development';

const server = app.listen(PORT, HOST, () => {
  console.log(`[Server] Campus Resolve Ledger Backend running in [${NODE_ENV}] mode on ${HOST}:${PORT}`);
  console.log(`[Server] Health check available at: http://localhost:${PORT}/api/health`);
  SchedulerService.startScheduler(pool);
});

let isShuttingDown = false;

async function gracefulShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[Server] ${signal} received. Shutting down gracefully...`);

  try {
    await SchedulerService.stopScheduler();
  } catch (err) {
    console.error('[Server] Error stopping scheduler:', err.message);
  }

  server.close(async () => {
    try {
      await pool.end();
    } catch (err) {
      console.error('[Server] Error closing DB pool:', err.message);
    }
    console.log('[Server] Process terminated.');
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default server;
