import { z } from 'zod';
import { BCRYPT_MAX_BYTES } from './password.js';

/**
 * Validation schema for public student registration.
 * Explicitly rejects client-specified role fields and enforces bcrypt limits.
 */
export const registerSchema = z
  .object({
    full_name: z
      .string({ required_error: 'Full name is required.' })
      .trim()
      .min(2, 'Full name must be at least 2 characters.')
      .max(150, 'Full name must not exceed 150 characters.'),
    email: z
      .string({ required_error: 'Email is required.' })
      .trim()
      .email('Please enter a valid email address.')
      .max(191, 'Email must not exceed 191 characters.'),
    password: z
      .string({ required_error: 'Password is required.' })
      .min(8, 'Password must be at least 8 characters long.')
      .max(72, 'Password must not exceed 72 characters.')
      .refine(
        (val) => Buffer.byteLength(val, 'utf8') <= BCRYPT_MAX_BYTES,
        `Password must not exceed ${BCRYPT_MAX_BYTES} bytes.`
      ),
    student_identifier: z
      .string({ required_error: 'Student identifier (USN/Roll number) is required.' })
      .trim()
      .min(3, 'Student identifier must be at least 3 characters.')
      .max(50, 'Student identifier must not exceed 50 characters.'),
    department_id: z
      .number({ invalid_type_error: 'Department ID must be a valid number.' })
      .int('Department ID must be an integer.')
      .positive('Department ID must be positive.')
      .optional()
      .nullable()
  })
  .strict({
    message: 'Unexpected fields in registration request. Role assignment cannot be specified by the client.'
  });

/**
 * Validation schema for user authentication / login.
 */
const EMAIL_OR_PHONE_REGEX = /^(?:[^\s@]+@[^\s@]+\.[^\s@]{2,}|[+]?[\d\s()-]{7,25})$/;

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email or phone number is required.' })
    .trim()
    .min(3, 'Please enter a valid email address or phone number.')
    .max(191)
    .refine((val) => EMAIL_OR_PHONE_REGEX.test(val), 'Please enter a valid email address or phone number.'),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(72, 'Password must not exceed 72 characters.'),
  role: z.string().trim().min(1).max(50).optional(),
  selected_role: z.string().trim().min(1).max(50).optional()
});

export const updateCredentialsSchema = z
  .object({
    email: z.string().trim().email('Please enter a valid email address.').max(191).optional(),
    phone: z
      .string()
      .trim()
      .max(25, 'Phone number must not exceed 25 characters.')
      .refine((val) => val === '' || /^[+]?[\d\s()-]{7,25}$/.test(val), 'Please enter a valid phone number.')
      .optional()
      .nullable(),
    current_password: z.string().min(1).max(72).optional(),
    new_password: z
      .string()
      .min(8, 'New password must be at least 8 characters long.')
      .max(72, 'Password must not exceed 72 characters.')
      .refine((val) => Buffer.byteLength(val, 'utf8') <= BCRYPT_MAX_BYTES, `Password must not exceed ${BCRYPT_MAX_BYTES} bytes.`)
      .optional()
  })
  .strict()
  .refine(
    (data) => data.email !== undefined || data.phone !== undefined || data.new_password !== undefined,
    { message: 'Provide at least an email, phone number, or new password to update.' }
  )
  .refine(
    (data) => !data.new_password || Boolean(data.current_password),
    { message: 'Current password is required to set a new password.' }
  );

export const registerFacultySchema = z
  .object({
    full_name: z.string().trim().min(2).max(150),
    email: z.string().trim().email().max(191),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(72)
      .refine((val) => Buffer.byteLength(val, 'utf8') <= BCRYPT_MAX_BYTES, `Password must not exceed ${BCRYPT_MAX_BYTES} bytes.`),
    phone: z.string().trim().min(7, 'Phone number is required.').max(25),
    department_id: z.number().int().positive().optional().nullable()
  })
  .strict({
    message: 'Unexpected fields in faculty registration request.'
  });

export const registerPrivilegedSchema = z
  .object({
    full_name: z.string().trim().min(2).max(150),
    email: z.string().trim().email().max(191),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .max(72)
      .refine((val) => Buffer.byteLength(val, 'utf8') <= BCRYPT_MAX_BYTES, `Password must not exceed ${BCRYPT_MAX_BYTES} bytes.`),
    phone: z.string().trim().min(7, 'Phone number is required.').max(25),
    department_id: z.number().int().positive().optional().nullable(),
    requested_role: z.enum(['Faculty Admin', 'HOD', 'Management'])
  })
  .strict({
    message: 'Unexpected fields in privileged registration request.'
  });
