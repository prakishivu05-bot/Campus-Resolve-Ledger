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
export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required.' })
    .trim()
    .email('Please enter a valid email address.'),
  password: z
    .string({ required_error: 'Password is required.' })
    .min(1, 'Password is required.')
    .max(72, 'Password must not exceed 72 characters.')
});
