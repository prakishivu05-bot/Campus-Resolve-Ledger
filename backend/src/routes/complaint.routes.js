import { Router } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import * as complaintController from '../controllers/complaint.controller.js';
import * as commitmentController from '../controllers/commitment.controller.js';
import * as resolutionController from '../controllers/resolution.controller.js';
import * as duplicateController from '../controllers/duplicate.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { handleComplaintUpload, handleResolutionUpload } from '../middleware/upload.js';

const router = Router();

const duplicateRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req.user?.id ? `dup:${req.user.id}` : ipKeyGenerator(req.ip || '127.0.0.1')),
  skip: () => process.env.NODE_ENV === 'test' && process.env.FORCE_DUPLICATE_RATE_LIMIT !== 'true',
  handler: (_req, res) => {
    res.status(429).json({
      success: false,
      message: 'Too many duplicate-detection requests. Please wait a minute before retrying.'
    });
  }
});

// All complaint routes require valid authentication
router.use(authenticate);

// 1. Submit a complaint (Students only, supports optional multipart evidence files)
router.post('/', handleComplaintUpload, complaintController.create);

// 1b. Privacy-safe related/duplicate complaint detection for draft submission
router.post('/detect-related', duplicateRateLimiter, duplicateController.detectForDraft);

// 2. List complaints (Role-scoped visibility)
router.get('/', complaintController.list);

// 3. Get single complaint details (Role-scoped visibility)
router.get('/:id', complaintController.getById);

// 3a. Role-scoped related/duplicate candidates & human review recording
router.get('/:id/related', duplicateRateLimiter, duplicateController.detectForComplaint);
router.post(
  '/:id/duplicate-reviews',
  duplicateRateLimiter,
  authorizeRoles('Administrator', 'Department Head'),
  duplicateController.recordReview
);
router.get(
  '/:id/duplicate-reviews/history',
  duplicateRateLimiter,
  duplicateController.getReviewHistory
);

// 3b. Authenticated complaint attachment download (Role-scoped visibility)
router.get('/:id/attachments/:attachmentId', complaintController.downloadAttachment);
router.get('/:id/attachments/:attachmentId/download', complaintController.downloadAttachment);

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
