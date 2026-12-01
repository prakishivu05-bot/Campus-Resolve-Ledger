import { z } from 'zod';

export const categoryIdParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'Category ID must be a positive integer.' })
    .int('Category ID must be an integer.')
    .positive('Category ID must be positive.')
});

export const queryCategorySchema = z
  .object({
    include_inactive: z.enum(['true', 'false']).optional()
  })
  .strict({ message: 'Unexpected query parameters.' });

export const createCategorySchema = z
  .object({
    category_name: z
      .string({ required_error: 'category_name is required.' })
      .trim()
      .min(3, 'category_name must be at least 3 characters.')
      .max(100, 'category_name must not exceed 100 characters.'),
    description: z
      .string()
      .trim()
      .max(1000, 'description must not exceed 1000 characters.')
      .nullable()
      .optional()
  })
  .strict({ message: 'Unexpected fields in category creation payload.' });

export const updateCategorySchema = z
  .object({
    category_name: z
      .string()
      .trim()
      .min(3, 'category_name must be at least 3 characters.')
      .max(100, 'category_name must not exceed 100 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'description must not exceed 1000 characters.')
      .nullable()
      .optional()
  })
  .strict({ message: 'Unexpected fields in category update payload.' })
  .refine((data) => data.category_name !== undefined || data.description !== undefined, {
    message: 'At least one field (category_name or description) must be provided.'
  });

export const updateCategoryStatusSchema = z
  .object({
    is_active: z.boolean({ required_error: 'is_active boolean is required.' })
  })
  .strict({ message: 'Unexpected fields in category status payload.' });
