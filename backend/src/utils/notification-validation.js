import { z } from 'zod';

/**
 * Validation schema for internal notification creation.
 */
export const internalNotificationSchema = z
  .object({
    recipient_user_id: z
      .number({ required_error: 'recipient_user_id is required.' })
      .int('recipient_user_id must be an integer.')
      .positive('recipient_user_id must be positive.'),
    complaint_id: z
      .number({ invalid_type_error: 'complaint_id must be an integer.' })
      .int('complaint_id must be an integer.')
      .positive('complaint_id must be positive.')
      .optional()
      .nullable(),
    commitment_id: z
      .number({ invalid_type_error: 'commitment_id must be an integer.' })
      .int('commitment_id must be an integer.')
      .positive('commitment_id must be positive.')
      .optional()
      .nullable(),
    notification_type: z
      .string({ required_error: 'notification_type is required.' })
      .trim()
      .min(1, 'notification_type cannot be empty.')
      .max(50, 'notification_type cannot exceed 50 characters.'),
    title: z
      .string({ required_error: 'title is required.' })
      .trim()
      .min(1, 'title cannot be empty.')
      .max(200, 'title cannot exceed 200 characters.'),
    message: z
      .string({ required_error: 'message is required.' })
      .trim()
      .min(1, 'message cannot be empty.')
      .max(2000, 'message cannot exceed 2000 characters.')
  })
  .strict();

/**
 * Validation schema for listing user notifications.
 */
export const listNotificationQuerySchema = z.object({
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
    .default(20),
  unread_only: z
    .preprocess(
      (val) => {
        if (typeof val === 'string') {
          const lower = val.toLowerCase().trim();
          if (lower === 'true' || lower === '1') return true;
          if (lower === 'false' || lower === '0') return false;
        }
        return val;
      },
      z.boolean().optional()
    )
    .optional()
});
