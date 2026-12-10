import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import { ExternalRoutingService } from '../services/external-routing.service.js';
import { ReopenDisputeService } from '../services/reopen-dispute.service.js';
import { JourneyTrackerService } from '../services/journey-tracker.service.js';
import { ClusterPriorityService } from '../services/cluster-priority.service.js';
import { DelayJustificationService } from '../services/delay-justification.service.js';

function parsePositiveId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw ApiError.badRequest('Invalid numeric identifier.');
  }
  return id;
}

export function createPhase2Router({
  externalRouting = new ExternalRoutingService(),
  reopenDispute = new ReopenDisputeService(),
  delayJustification = new DelayJustificationService()
} = {}) {
  const router = Router();
  router.use(authenticate);

  // Part 2: External Department Routing (Exam / Placement)
  router.get(
    '/external-departments',
    authorizeRoles('Faculty Admin', 'System Admin', 'HOD'),
    asyncHandler(async (req, res) => {
      const includeInactive = String(req.query.includeInactive || '').toLowerCase() === 'true';
      const departments = await externalRouting.listExternalDepartments({ includeInactive });
      res.status(200).json({ success: true, data: { departments } });
    })
  );

  router.post(
    '/external-departments',
    authorizeRoles('System Admin', 'Faculty Admin'),
    asyncHandler(async (req, res) => {
      const department = await externalRouting.upsertExternalDepartment(req.body, req.user, req.ip || null);
      res.status(200).json({ success: true, data: { department } });
    })
  );

  router.get(
    '/complaints/:id/referrals',
    asyncHandler(async (req, res) => {
      const referrals = await externalRouting.listReferralsForComplaint(parsePositiveId(req.params.id), req.user);
      res.status(200).json({ success: true, data: { referrals } });
    })
  );

  router.post(
    '/complaints/:id/referrals',
    authorizeRoles('Faculty Admin'),
    asyncHandler(async (req, res) => {
      const referral = await externalRouting.createReferral(
        parsePositiveId(req.params.id),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(201).json({ success: true, data: { referral } });
    })
  );

  router.patch(
    '/referrals/:referralId',
    authorizeRoles('Faculty Admin'),
    asyncHandler(async (req, res) => {
      const referral = await externalRouting.updateReferralStatus(
        parsePositiveId(req.params.referralId),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(200).json({ success: true, data: { referral } });
    })
  );

  router.post(
    '/referrals/:referralId/send-email',
    authorizeRoles('Faculty Admin'),
    asyncHandler(async (req, res) => {
      const delivery = await externalRouting.sendReferralEmail(
        parsePositiveId(req.params.referralId),
        req.body || {},
        req.user,
        req.ip || null
      );
      res.status(200).json({ success: true, data: { delivery } });
    })
  );

  // Part 3: Complaint Reopening & False Dispute Handling
  router.post(
    '/complaints/:id/reopen',
    authorizeRoles('Student', 'HOD', 'Faculty'),
    asyncHandler(async (req, res) => {
      const data = await reopenDispute.openDisputeCycle(
        parsePositiveId(req.params.id),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/reopen/faculty-inspection',
    authorizeRoles('Faculty'),
    asyncHandler(async (req, res) => {
      const data = await reopenDispute.submitFacultyInspection(
        parsePositiveId(req.params.id),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(200).json({ success: true, data });
    })
  );

  router.post(
    '/complaints/:id/reopen/admin-decision',
    authorizeRoles('Faculty Admin'),
    asyncHandler(async (req, res) => {
      const data = await reopenDispute.decideDispute(
        parsePositiveId(req.params.id),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(200).json({ success: true, data });
    })
  );

  router.get(
    '/complaints/:id/reopen-cycles',
    asyncHandler(async (req, res) => {
      const cycles = await reopenDispute.listCycles(parsePositiveId(req.params.id), req.user);
      res.status(200).json({ success: true, data: { cycles } });
    })
  );

  // Part 4: Dynamic Complaint Journey Tracker
  router.get(
    '/complaints/:id/journey',
    asyncHandler(async (req, res) => {
      const journey = await JourneyTrackerService.getComplaintJourney(parsePositiveId(req.params.id), req.user);
      res.status(200).json({ success: true, data: journey });
    })
  );

  // Part 6: Repeated Complaint Clusters & Dynamic Priority
  router.get(
    '/clusters',
    authorizeRoles('HOD', 'Faculty Admin', 'Management', 'System Admin'),
    asyncHandler(async (req, res) => {
      const clusters = await ClusterPriorityService.listClusters(req.user);
      res.status(200).json({ success: true, data: { clusters } });
    })
  );

  // Part 7: Deadline Delay Justifications
  router.post(
    '/complaints/:id/delay-justification',
    authorizeRoles('HOD'),
    asyncHandler(async (req, res) => {
      const data = await delayJustification.submitDelayJustification(
        parsePositiveId(req.params.id),
        req.body,
        req.user,
        req.ip || null
      );
      res.status(201).json({ success: true, data });
    })
  );

  router.get(
    '/complaints/:id/delay-justifications',
    asyncHandler(async (req, res) => {
      const justifications = await delayJustification.listDelayJustifications(
        parsePositiveId(req.params.id),
        req.user
      );
      res.status(200).json({ success: true, data: { justifications } });
    })
  );

  return router;
}

export default createPhase2Router();
