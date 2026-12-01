import { EscalationService } from '../services/escalation.service.js';
import {
  escalationIdParamSchema,
  queryEscalationsSchema,
  acknowledgeEscalationSchema,
  resolveEscalationSchema
} from '../utils/escalation-validation.js';
import { asyncHandler } from '../utils/async-handler.js';

export const listEscalations = asyncHandler(async (req, res) => {
  const query = queryEscalationsSchema.parse(req.query);
  const result = await EscalationService.listEscalations(query, req.user);

  return res.status(200).json({
    success: true,
    message: 'Escalations retrieved successfully.',
    data: result
  });
});

export const getEscalationById = asyncHandler(async (req, res) => {
  const { id } = escalationIdParamSchema.parse(req.params);
  const escalation = await EscalationService.getEscalationById(id, req.user);

  return res.status(200).json({
    success: true,
    message: 'Escalation retrieved successfully.',
    data: { escalation }
  });
});

export const acknowledgeEscalation = asyncHandler(async (req, res) => {
  const { id } = escalationIdParamSchema.parse(req.params);
  acknowledgeEscalationSchema.parse(req.body || {});
  const escalation = await EscalationService.acknowledgeEscalation(id, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'Escalation acknowledged successfully.',
    data: { escalation }
  });
});

export const resolveEscalation = asyncHandler(async (req, res) => {
  const { id } = escalationIdParamSchema.parse(req.params);
  const { remarks } = resolveEscalationSchema.parse(req.body || {});
  const escalation = await EscalationService.resolveEscalation(id, remarks, req.user, req.ip);

  return res.status(200).json({
    success: true,
    message: 'Escalation resolved successfully.',
    data: { escalation }
  });
});
