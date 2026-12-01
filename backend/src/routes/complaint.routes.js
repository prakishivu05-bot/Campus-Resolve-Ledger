import { Router } from 'express';
import * as complaintController from '../controllers/complaint.controller.js';
import * as commitmentController from '../controllers/commitment.controller.js';
import * as resolutionController from '../controllers/resolution.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { handleResolutionUpload } from '../middleware/upload.js';

const router = Router();

// All complaint routes require valid authentication
router.use(authenticate);

// 1. Submit a complaint (Students only)
router.post('/', complaintController.create);

// 2. List complaints (Role-scoped visibility)
router.get('/', complaintController.list);

// 3. Get single complaint details (Role-scoped visibility)
router.get('/:id', complaintController.getById);

// 4. Assign / reassign complaint (Administrator and Department Head only)
router.post(
  '/:id/assign',
  authorizeRoles('Administrator', 'Department Head'),
  complaintController.assign
);

// 5. Update complaint status (Staff, Department Head, Administrator)
router.patch(
  '/:id/status',
  authorizeRoles('Staff', 'Department Head', 'Administrator'),
  complaintController.updateStatus
);

// 6. Create formal commitment for complaint (Staff, Department Head, Administrator)
router.post(
  '/:id/commitments',
  authorizeRoles('Staff', 'Department Head', 'Administrator'),
  commitmentController.createForComplaint
);

// 7. List commitments for complaint (Role-scoped visibility)
router.get('/:id/commitments', commitmentController.listForComplaint);

// 8. Submit formal resolution with evidence (Staff only)
router.post(
  '/:id/resolutions',
  authorizeRoles('Staff'),
  handleResolutionUpload,
  resolutionController.submit
);

// 9. Get resolution history for complaint (Role-scoped visibility)
router.get('/:id/resolutions', resolutionController.getForComplaint);

export default router;
