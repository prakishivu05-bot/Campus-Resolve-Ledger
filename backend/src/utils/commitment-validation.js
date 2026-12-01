import { z } from 'zod';

export const COMMITMENT_STATUSES = ['active', 'fulfilled', 'overdue', 'cancelled'];

/**
 * Validation schema for commitment creation.
 * Accepts either `required_action` or `action_statement` to match schema and terminology.
 * Strictly verifies future deadline and positive integer IDs.
 */
export const createCommitmentSchema = z
  .object({
    action_statement: z
      .string()
      .trim()
      .min(5, 'Action statement must be at least 5 characters.')
      .max(2000, 'Action statement must not exceed 2000 characters.')
      .optional(),
    required_action: z
      .string()
      .trim()
      .min(5, 'Action statement (required_action) must be at least 5 characters.')
      .max(2000, 'Action statement must not exceed 2000 characters.')
      .optional(),
    expected_outcome: z
      .string({ required_error: 'Expected outcome is required.' })
      .trim()
      .min(5, 'Expected outcome must be at least 5 characters.')
      .max(2000, 'Expected outcome must not exceed 2000 characters.'),
    deadline: z
      .string({ required_error: 'Commitment deadline is required.' })
      .trim()
      .refine((val) => !isNaN(Date.parse(val)), {
        message: 'Deadline must be a valid ISO 8601 date string.'
      })
      .refine((val) => new Date(val).getTime() > Date.now(), {
        message: 'Commitment deadline must be a future date and time.'
      }),
    responsible_user_id: z
      .number({ invalid_type_error: 'Responsible user ID must be a positive integer.' })
      .int('Responsible user ID must be an integer.')
      .positive('Responsible user ID must be positive.')
      .optional()
  })
  .strict({
    message: 'Unexpected fields in commitment creation request.'
  })
  .refine((data) => Boolean(data.required_action || data.action_statement), {
    message: 'Action statement (action_statement or required_action) is required.',
    path: ['required_action']
  })
  .transform((data) => ({
    ...data,
    required_action: data.required_action || data.action_statement
  }));

/**
 * Validation schema for commitment status update.
 * Accepts optional reason/reopening_reason for audit tracking (mandatory when reopening fulfilled commitments).
 */
export const updateCommitmentStatusSchema = z
  .object({
    status: z.enum(COMMITMENT_STATUSES, {
      errorMap: () => ({
        message: `Status must be one of: ${COMMITMENT_STATUSES.join(', ')}`
      })
    }),
    reason: z
      .string()
      .trim()
      .max(1000, 'Reason must not exceed 1000 characters.')
      .optional(),
    reopening_reason: z
      .string()
      .trim()
      .max(1000, 'Reopening reason must not exceed 1000 characters.')
      .optional()
  })
  .strict({
    message: 'Unexpected fields in commitment status update request.'
  })
  .transform((data) => ({
    ...data,
    reason: (data.reason || data.reopening_reason || '').trim() || undefined,
    reopening_reason: (data.reopening_reason || data.reason || '').trim() || undefined
  }));

/**
 * Validation schema for listing query filters.
 */
export const queryCommitmentSchema = z.object({
  page: z.coerce
    .number()
    .int()
    .min(1, 'Page must be >= 1.')
    .default(1),
  limit: z.coerce
    .number()
    .int()
    .min(1, 'Limit must be >= 1.')
    .max(50, 'Limit cannot exceed 50.')
    .default(10),
  status: z
    .enum(COMMITMENT_STATUSES)
    .optional()
});
