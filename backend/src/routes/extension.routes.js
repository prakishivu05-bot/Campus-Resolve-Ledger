import { Router } from 'express';
import * as extensionController from '../controllers/extension.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// All extension routes require authentication
router.use(authenticate);

// 1. Get extension review queue (Department Head & Administrator only)
router.get(
  '/',
  authorizeRoles('Department Head', 'Administrator'),
  extensionController.getReviewQueue
);

// 2. Get individual extension details (Role-scoped access)
router.get(
  '/:id',
  extensionController.getById
);

// 3. Approve extension request (Department Head & Administrator only)
router.post(
  '/:id/approve',
  authorizeRoles('Department Head', 'Administrator'),
  extensionController.approve
);

// 4. Reject extension request (Department Head & Administrator only)
router.post(
  '/:id/reject',
  authorizeRoles('Department Head', 'Administrator'),
  extensionController.reject
);

export default router;
