import { z } from 'zod';

/**
 * Validation schema for resolution submission payload.
 * Client supplies:
 * - resolution_description: Minimum 20 non-whitespace characters detailing work done and outcome.
 * - commitment_id (optional): Positive integer ID of associated commitment.
 *
 * Client cannot supply stored_filename, storage_path, or verified mime_type.
 */
export const submitResolutionSchema = z.object({
  resolution_description: z
    .string({
      required_error: 'Resolution description is mandatory.'
    })
    .trim()
    .min(20, 'Resolution description must contain at least 20 non-whitespace characters.')
    .max(5000, 'Resolution description cannot exceed 5000 characters.'),
  commitment_id: z
    .union([z.number().int().positive(), z.string().regex(/^\d+$/).transform(Number)])
    .optional()
    .nullable()
});

/**
 * Validation schema for student resolution verification.
 * Client supplies:
 * - decision: 'accepted' or 'disputed'
 * - remarks: optional for accepted, mandatory for disputed (minimum 15 characters)
 */
export const verifyResolutionSchema = z
  .object({
    decision: z.enum(['accepted', 'disputed'], {
      required_error: "Verification decision is mandatory. Must be either 'accepted' or 'disputed'."
    }),
    remarks: z
      .string({
        invalid_type_error: 'Remarks must be a string.'
      })
      .trim()
      .max(2000, 'Remarks cannot exceed 2000 characters.')
      .optional()
      .nullable()
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'disputed') {
      const cleanRemarks = (data.remarks || '').trim();
      if (!cleanRemarks || cleanRemarks.length < 15) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['remarks'],
          message: 'Dispute remarks are mandatory and must contain at least 15 meaningful characters.'
        });
      }
    }
  });

/**
 * Validates array of uploaded files passed from multer.
 */
export function validateEvidenceFiles(files) {
  if (!files) return [];

  if (!Array.isArray(files)) {
    throw new Error('Evidence files must be provided as an array.');
  }

  if (files.length > 5) {
    throw new Error('Maximum of 5 evidence files are permitted per resolution submission.');
  }

  for (const file of files) {
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`File '${file.originalname}' exceeds the maximum allowed size of 10 MB.`);
    }
  }

  return files;
}
