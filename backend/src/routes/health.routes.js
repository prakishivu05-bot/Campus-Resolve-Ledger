import fs from 'node:fs';
import { Router } from 'express';
import pool from '../config/database.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { COMPLAINT_UPLOAD_DIR, RESOLUTION_UPLOAD_DIR } from '../middleware/upload.js';
import { SchedulerService } from '../services/scheduler.service.js';
import { loadAiConfig } from '../config/ai.config.js';
import { AiService } from '../services/ai/ai.service.js';
import { asyncHandler } from '../utils/async-handler.js';

export function createHealthRouter({
  dbPool = pool,
  scheduler = SchedulerService,
  storageDirs = [COMPLAINT_UPLOAD_DIR, RESOLUTION_UPLOAD_DIR],
  aiStatusProvider = () => new AiService(loadAiConfig()).getStatus()
} = {}) {
  const router = Router();

  router.get(
    '/system',
    authenticate,
    authorizeRoles('Administrator', 'System Admin'),
    asyncHandler(async (_req, res) => {
      let databaseStatus = 'error';
      try {
        await dbPool.query('SELECT 1');
        databaseStatus = 'connected';
      } catch {
        databaseStatus = 'error';
      }

      let storageStatus = 'unavailable';
      try {
        await Promise.all(
          storageDirs.map((dir) => fs.promises.access(dir, fs.constants.R_OK | fs.constants.W_OK))
        );
        storageStatus = 'configured';
      } catch {
        storageStatus = 'unavailable';
      }

      const schedulerActive = Boolean(scheduler?._intervalId);
      const aiStatus = aiStatusProvider();
      const aiEnabled = Boolean(aiStatus?.enabled);

      res.status(200).json({
        success: true,
        data: {
          api: 'healthy',
          database: databaseStatus,
          authentication: 'verified',
          scheduler: schedulerActive ? 'active' : 'stopped',
          storage: storageStatus,
          ai: {
            enabled: aiEnabled,
            status: aiEnabled ? 'enabled' : 'disabled'
          },
          timestamp: new Date().toISOString()
        }
      });
    })
  );

  return router;
}

export default createHealthRouter();
