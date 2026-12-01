import { z } from 'zod';

export const departmentIdParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'Department ID must be a positive integer.' })
    .int('Department ID must be an integer.')
    .positive('Department ID must be positive.')
});

export const queryDepartmentSchema = z
  .object({
    include_inactive: z.enum(['true', 'false']).optional(),
    search: z.string().trim().max(100, 'search must not exceed 100 characters.').optional()
  })
  .strict({ message: 'Unexpected query parameters.' });

export const createDepartmentSchema = z
  .object({
    department_name: z
      .string({ required_error: 'department_name is required.' })
      .trim()
      .min(2, 'department_name must be at least 2 characters.')
      .max(100, 'department_name must not exceed 100 characters.'),
    description: z
      .string()
      .trim()
      .max(2000, 'description must not exceed 2000 characters.')
      .nullable()
      .optional(),
    department_head_id: z.coerce
      .number({ invalid_type_error: 'department_head_id must be a positive integer.' })
      .int('department_head_id must be an integer.')
      .positive('department_head_id must be positive.')
      .nullable()
      .optional()
  })
  .strict({ message: 'Unexpected fields in department creation payload.' });

export const updateDepartmentSchema = z
  .object({
    department_name: z
      .string()
      .trim()
      .min(2, 'department_name must be at least 2 characters.')
      .max(100, 'department_name must not exceed 100 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(2000, 'description must not exceed 2000 characters.')
      .nullable()
      .optional(),
    department_head_id: z.coerce
      .number({ invalid_type_error: 'department_head_id must be a positive integer.' })
      .int('department_head_id must be an integer.')
      .positive('department_head_id must be positive.')
      .nullable()
      .optional()
  })
  .strict({ message: 'Unexpected fields in department update payload.' })
  .refine(
    (data) =>
      data.department_name !== undefined ||
      data.description !== undefined ||
      data.department_head_id !== undefined,
    { message: 'At least one field must be provided for update.' }
  );

export const updateDepartmentStatusSchema = z
  .object({
    is_active: z.boolean({ required_error: 'is_active boolean is required.' })
  })
  .strict({ message: 'Unexpected fields in department status payload.' });
