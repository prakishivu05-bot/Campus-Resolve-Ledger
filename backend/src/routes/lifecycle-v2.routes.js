import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import { LifecycleOrchestratorService } from '../services/lifecycle-orchestrator.service.js';
import { WorkflowV2Service } from '../services/workflow-v2.service.js';
import { handleResolutionUpload, removeUploadedFiles } from '../middleware/upload.js';

function parsePositiveId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw ApiError.badRequest('Invalid numeric identifier.');
  }
  return id;
}

export function createLifecycleV2Router({
  orchestrator = new LifecycleOrchestratorService(),
  workflowV2 = new WorkflowV2Service()
} = {}) {
  const router = Router();
  router.use(authenticate);

  router.post(
    '/complaints/:id/admin-verify',
    authorizeRoles('Administrator'),
    asyncHandler(async (req, res) => {
      const data = await orchestrator.verifyAsAdmin(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/hod-verify',
    authorizeRoles('Department Head'),
    asyncHandler(async (req, res) => {
      const data = await orchestrator.verifyAsHod(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/assign',
    authorizeRoles('Administrator', 'Department Head'),
    asyncHandler(async (req, res) => {
      const data = await orchestrator.assignComplaint(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/investigate',
    authorizeRoles('Staff'),
    asyncHandler(async (req, res) => {
      const data = await orchestrator.startInvestigation(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/resolutions',
    authorizeRoles('Staff'),
    handleResolutionUpload,
    asyncHandler(async (req, res) => {
      const uploadedFiles = Array.isArray(req.files) ? req.files : [];
      try {
        const data = await orchestrator.submitResolutionProposal(
          parsePositiveId(req.params.id),
          req.body,
          req.user,
          req.ip || null,
          uploadedFiles
        );
        res.status(201).json({ success: true, data });
      } catch (err) {
        await removeUploadedFiles(uploadedFiles);
        throw err;
      }
    })
  );

  router.post(
    '/resolutions/:id/confirm',
    authorizeRoles('Student', 'Department Head'),
    asyncHandler(async (req, res) => {
      const data = await orchestrator.confirmOrDisputeResolution(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.get(
    '/complaints/:id/progress',
    asyncHandler(async (req, res) => {
      const data = await orchestrator.getProgress(parsePositiveId(req.params.id), req.user);
      res.status(200).json({ success: true, data });
    })
  );

  // Task 71 — Six-Role Workflow Endpoints (Faculty Admin, HOD Routing, Management, Progress Notes, 2-Party Closure, Timeline)
  router.post(
    '/complaints/:id/faculty-admin-verify',
    authorizeRoles('Faculty Admin'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.facultyAdminVerify(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/clarification-response',
    authorizeRoles('Student', 'Faculty', 'HOD'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.respondToClarification(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/hod-decision',
    authorizeRoles('HOD', 'Department Head'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.hodRoutingDecision(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/management-resubmit',
    authorizeRoles('HOD', 'Department Head'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.resubmitToManagement(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.get(
    '/management/requests',
    authorizeRoles('Management'),
    asyncHandler(async (req, res) => {
      const requests = await workflowV2.listManagementRequests(req.user);
      res.status(200).json({ success: true, data: { requests } });
    })
  );

  router.post(
    '/management/requests/:requestId/decide',
    authorizeRoles('Management'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.decideManagementRequest(parsePositiveId(req.params.requestId), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/progress-notes',
    authorizeRoles('Faculty', 'Staff'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.addProgressNote(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(201).json({ success: true, data });
    })
  );

  router.post(
    '/resolutions/:id/confirm-two-party',
    authorizeRoles('Student', 'Faculty', 'Staff', 'HOD', 'Department Head'),
    asyncHandler(async (req, res) => {
      const data = await workflowV2.confirmAsTwoParties(parsePositiveId(req.params.id), req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data });
    })
  );

  router.get(
    '/complaints/:id/timeline',
    asyncHandler(async (req, res) => {
      const data = await workflowV2.getFullTimeline(parsePositiveId(req.params.id), req.user);
      res.status(200).json({ success: true, data });
    })
  );

  return router;
}

export default createLifecycleV2Router();
