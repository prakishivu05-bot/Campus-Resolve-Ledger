import { z } from 'zod';

export const queryStaffSchema = z
  .object({
    department_id: z.coerce
      .number({ invalid_type_error: 'department_id must be a positive integer.' })
      .int('department_id must be an integer.')
      .positive('department_id must be positive.')
      .optional(),
    assignment_status: z.enum(['all', 'assigned', 'unassigned']).optional(),
    search: z.string().trim().max(100).optional()
  })
  .strict({ message: 'Unexpected query parameters.' });
