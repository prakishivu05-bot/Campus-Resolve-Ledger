import { z } from 'zod';

/**
 * Validation schema for submitting a deadline extension request.
 * - requested_deadline: ISO 8601 string, must parse and be in the future.
 * - reason: Non-empty string with at least 10 non-whitespace characters.
 */
export const requestExtensionSchema = z
  .object({
    requested_deadline: z
      .string({ required_error: 'Requested deadline is required.' })
      .trim()
      .refine((val) => !isNaN(Date.parse(val)), {
        message: 'Requested deadline must be a valid ISO 8601 date string.'
      })
      .refine((val) => new Date(val).getTime() > Date.now(), {
        message: 'Requested deadline must be a future date and time.'
      }),
    reason: z
      .string({ required_error: 'Reason for extension is required.' })
      .trim()
      .min(10, 'Reason for extension must be at least 10 non-whitespace characters.')
      .max(2000, 'Reason for extension must not exceed 2000 characters.')
  })
  .strict({
    message: 'Unexpected fields in extension request payload.'
  });

/**
 * Validation schema for approving a deadline extension.
 * Remarks are optional for approval, but if provided, must not exceed 2000 characters.
 */
export const approveExtensionSchema = z
  .object({
    remarks: z
      .string()
      .trim()
      .max(2000, 'Approval remarks must not exceed 2000 characters.')
      .optional(),
    approval_remarks: z
      .string()
      .trim()
      .max(2000, 'Approval remarks must not exceed 2000 characters.')
      .optional()
  })
  .strict({
    message: 'Unexpected fields in extension approval payload.'
  })
  .transform((data) => ({
    remarks: data.remarks || data.approval_remarks || null
  }));

/**
 * Validation schema for rejecting a deadline extension.
 * Rejection strictly requires meaningful remarks of at least 5 non-whitespace characters.
 */
export const rejectExtensionSchema = z
  .object({
    remarks: z
      .string()
      .trim()
      .optional(),
    approval_remarks: z
      .string()
      .trim()
      .optional()
  })
  .strict({
    message: 'Unexpected fields in extension rejection payload.'
  })
  .transform((data) => ({
    remarks: (data.remarks || data.approval_remarks || '').trim()
  }))
  .refine((data) => Boolean(data.remarks && data.remarks.length >= 5), {
    message: 'Rejection requires meaningful remarks of at least 5 non-whitespace characters.',
    path: ['remarks']
  });

/**
 * Validation schema for querying the extension review queue.
 */
export const queryExtensionSchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'all']).optional(),
  approval_status: z.enum(['pending', 'approved', 'rejected', 'all']).optional(),
  commitment_id: z.coerce
    .number({ invalid_type_error: 'Commitment ID must be a positive integer.' })
    .int('Commitment ID must be an integer.')
    .positive('Commitment ID must be positive.')
    .optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(20)
});
