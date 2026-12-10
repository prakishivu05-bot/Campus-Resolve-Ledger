import { z } from 'zod';

export const COMPLAINT_SEVERITIES = ['low', 'medium', 'high', 'critical'];

export const COMPLAINT_STATUSES = [
  'submitted',
  'under_review',
  'assigned',
  'in_progress',
  'awaiting_verification',
  'reopened',
  'resolved',
  'closed',
  'rejected'
];

/**
 * Validation schema for student complaint submission.
 * Strictly disallows client injection of ownership, code, or status.
 */
export const createComplaintSchema = z
  .object({
    title: z
      .string({ required_error: 'Complaint title is required.' })
      .trim()
      .min(5, 'Title must be at least 5 characters.')
      .max(200, 'Title must not exceed 200 characters.'),
    description: z
      .string({ required_error: 'Detailed description is required.' })
      .trim()
      .min(10, 'Description must be at least 10 characters.'),
    category_id: z
      .number({ required_error: 'Category ID is required.' })
      .int('Category ID must be an integer.')
      .positive('Category ID must be positive.'),
    department_id: z
      .number({ invalid_type_error: 'Department ID must be a valid integer.' })
      .int('Department ID must be an integer.')
      .positive('Department ID must be positive.')
      .optional()
      .nullable(),
    location: z
      .string({ required_error: 'Location is required.' })
      .trim()
      .min(2, 'Location must be at least 2 characters.')
      .max(150, 'Location must not exceed 150 characters.'),
    severity: z
      .enum(COMPLAINT_SEVERITIES, {
        errorMap: () => ({ message: 'Severity must be one of: low, medium, high, critical.' })
      })
      .default('medium'),
    is_confidential: z.boolean().optional().default(false),
    requested_deadline: z.string().trim().max(40).optional().nullable()
  })
  .strict({
    message: 'Unexpected fields in complaint submission. System-managed fields cannot be specified.'
  });

/**
 * Validation schema for complaint assignment.
 */
export const assignComplaintSchema = z
  .object({
    assigned_to: z
      .number({ required_error: 'Target staff user ID (assigned_to) is required.' })
      .int('Target user ID must be an integer.')
      .positive('Target user ID must be positive.'),
    department_id: z
      .number({ invalid_type_error: 'Department ID must be an integer.' })
      .int('Department ID must be an integer.')
      .positive('Department ID must be positive.')
      .optional()
      .nullable(),
    assignment_notes: z
      .string()
      .trim()
      .max(500, 'Assignment notes must not exceed 500 characters.')
      .optional()
      .nullable()
  })
  .strict({
    message: 'Unexpected fields in assignment request.'
  });

/**
 * Validation schema for complaint status transition.
 */
export const updateStatusSchema = z
  .object({
    status: z.enum(COMPLAINT_STATUSES, {
      errorMap: () => ({
        message: `Status must be one of: ${COMPLAINT_STATUSES.join(', ')}`
      })
    }),
    remarks: z
      .string()
      .trim()
      .max(500, 'Remarks must not exceed 500 characters.')
      .optional()
      .nullable()
  })
  .strict({
    message: 'Unexpected fields in status update request.'
  });

/**
 * Validation schema for listing query filters.
 */
export const queryComplaintSchema = z.object({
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
    .enum(COMPLAINT_STATUSES)
    .optional(),
  category_id: z.coerce
    .number()
    .int()
    .positive()
    .optional(),
  department_id: z.coerce
    .number()
    .int()
    .positive()
    .optional(),
  search: z
    .string()
    .trim()
    .max(100)
    .optional()
});
