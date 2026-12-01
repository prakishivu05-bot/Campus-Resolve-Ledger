import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import {
  listEscalations,
  getEscalationById,
  acknowledgeEscalation,
  resolveEscalation
} from '../controllers/escalation.controller.js';

const router = Router();

router.use(authenticate);
router.use(authorizeRoles('Administrator', 'Department Head'));

router.get('/', listEscalations);
router.get('/:id', getEscalationById);
router.patch('/:id/acknowledge', acknowledgeEscalation);
router.patch('/:id/resolve', resolveEscalation);

export default router;
