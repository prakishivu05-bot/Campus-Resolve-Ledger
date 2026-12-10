import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { listAuditLogs } from '../controllers/audit.controller.js';

const router = Router();

// Strictly restricted to System Admin / Administrator
router.use(authenticate, authorizeRoles('Administrator', 'System Admin'));

router.get('/', listAuditLogs);

export default router;
