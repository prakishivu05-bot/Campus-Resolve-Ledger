import { z } from 'zod';

export const userIdParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'User ID must be a positive integer.' })
    .int('User ID must be an integer.')
    .positive('User ID must be positive.')
});

export const queryUsersSchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(100).optional(),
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
    ]).optional(),
    approval_status: z.enum(['pending', 'approved', 'rejected']).optional(),
    privileged_only: z.enum(['true', 'false']).optional(),
    department_id: z.union([
      z.literal('unassigned'),
      z.coerce.number().int().positive()
    ]).optional(),
    is_active: z.enum(['true', 'false']).optional()
  })
  .strict({ message: 'Unexpected query parameters.' });

export const updateUserSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(2, 'full_name must be at least 2 characters.')
      .max(150, 'full_name must not exceed 150 characters.')
      .optional(),
    phone: z
      .string()
      .trim()
      .max(25, 'phone must not exceed 25 characters.')
      .nullable()
      .optional(),
    department_id: z.coerce
      .number({ invalid_type_error: 'department_id must be a positive integer.' })
      .int('department_id must be an integer.')
      .positive('department_id must be positive.')
      .nullable()
      .optional()
  })
  .strict({ message: 'Unexpected or restricted fields in user update payload. Role changes are not permitted via this endpoint.' })
  .refine(
    (data) =>
      data.full_name !== undefined ||
      data.phone !== undefined ||
      data.department_id !== undefined,
    { message: 'At least one permitted field (full_name, phone, or department_id) must be provided.' }
  );

export const updateUserStatusSchema = z
  .object({
    is_active: z.boolean({ required_error: 'is_active boolean is required.' })
  })
  .strict({ message: 'Unexpected fields in user status payload.' });

export const assignStaffDepartmentSchema = z
  .object({
    department_id: z.coerce
      .number({ required_error: 'department_id is required.', invalid_type_error: 'department_id must be a positive integer.' })
      .int('department_id must be an integer.')
      .positive('department_id must be positive.')
  })
  .strict({ message: 'Unexpected fields in department assignment payload.' });
