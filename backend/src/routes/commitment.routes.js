import { Router } from 'express';
import * as commitmentController from '../controllers/commitment.controller.js';
import * as extensionController from '../controllers/extension.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// All commitment routes require authentication
router.use(authenticate);

// 1. Get commitment details (Role-scoped access)
router.get('/:id', commitmentController.getById);

// 2. Update commitment status (Staff, Department Head, Administrator)
router.patch(
  '/:id/status',
  authorizeRoles('Staff', 'Department Head', 'Administrator'),
  commitmentController.updateStatus
);

// 3. Submit deadline extension request (Staff only)
router.post(
  '/:id/extensions',
  authorizeRoles('Staff'),
  extensionController.requestExtension
);

// 4. List extension history for commitment (Role-scoped access)
router.get('/:id/extensions', extensionController.listForCommitment);

export default router;
