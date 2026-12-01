import { z } from 'zod';

export const escalationIdParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'Escalation ID must be a positive integer.' })
    .int('Escalation ID must be an integer.')
    .positive('Escalation ID must be positive.')
});

export const queryEscalationsSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(['open', 'acknowledged', 'resolved']).optional(),
    escalation_level: z.coerce.number().int().min(1).max(2).optional(),
    department_id: z.coerce.number().int().positive().optional()
  })
  .strict({ message: 'Unexpected query parameters.' });

export const acknowledgeEscalationSchema = z
  .object({
    remarks: z.string().trim().max(500).optional()
  })
  .strict({ message: 'Unexpected fields in acknowledgement payload.' });

export const resolveEscalationSchema = z
  .object({
    remarks: z
      .string({ required_error: 'Resolution remarks are required.' })
      .trim()
      .min(5, 'Resolution remarks must be at least 5 characters.')
      .max(1000, 'Resolution remarks must not exceed 1000 characters.')
  })
  .strict({ message: 'Unexpected fields in resolution payload.' });
