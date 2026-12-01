import { Router } from 'express';
import * as resolutionController from '../controllers/resolution.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// All resolution routes require valid authentication
router.use(authenticate);

// 1. Get single resolution details with evidence & verifications
router.get('/:id', resolutionController.getById);

// 2. Private evidence download / access
router.get('/:id/attachments/:attachmentId', resolutionController.downloadAttachment);
router.get('/:id/attachments/:attachmentId/download', resolutionController.downloadAttachment);

// 3. Student resolution verification (accepted / disputed)
router.post(
  '/:id/verify',
  authorizeRoles('Student'),
  resolutionController.verify
);

export default router;
