import { z } from 'zod';
import { AuditService } from '../services/audit.service.js';
import { asyncHandler } from '../utils/async-handler.js';

export const queryAuditLogsSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100).optional(),
    action: z.string().trim().max(100).optional(),
    entity_type: z.string().trim().max(60).optional(),
    role: z.enum([
      'Student',
      'Staff',
      'Faculty',
      'Faculty Admin',
      'Department Head',
      'HOD',
      'Management',
      'Administrator',
      'System Admin'
    ]).optional()
  })
  .strict({ message: 'Unexpected query parameters.' });

export const listAuditLogs = asyncHandler(async (req, res) => {
  const query = queryAuditLogsSchema.parse(req.query);
  const result = await AuditService.listAuditLogs(query);

  return res.status(200).json({
    success: true,
    message: 'Audit logs retrieved successfully.',
    data: result
  });
});
