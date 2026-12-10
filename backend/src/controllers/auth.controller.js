import {
  registerSchema,
  registerFacultySchema,
  registerPrivilegedSchema,
  loginSchema,
  updateCredentialsSchema
} from '../utils/validation.js';
import { AuthService } from '../services/auth.service.js';
import { asyncHandler } from '../utils/async-handler.js';

/**
 * Controller handling authentication endpoints.
 */
export const register = asyncHandler(async (req, res) => {
  // Validate request body against strict Zod schema
  const validatedData = registerSchema.parse(req.body);

  const newStudent = await AuthService.registerStudent(validatedData, undefined, {
    ipAddress: req.ip || null
  });

  return res.status(201).json({
    success: true,
    message: 'Student account registered successfully.',
    data: {
      user: newStudent
    }
  });
});

export const registerFaculty = asyncHandler(async (req, res) => {
  const validatedData = registerFacultySchema.parse(req.body);
  const newFaculty = await AuthService.registerFaculty(validatedData, undefined, {
    ipAddress: req.ip || null
  });

  return res.status(201).json({
    success: true,
    message: 'Faculty account registered successfully.',
    data: {
      user: newFaculty
    }
  });
});

export const registerPrivileged = asyncHandler(async (req, res) => {
  const validatedData = registerPrivilegedSchema.parse(req.body);
  const pendingUser = await AuthService.registerPrivilegedRole(validatedData, undefined, {
    ipAddress: req.ip || null
  });

  return res.status(201).json({
    success: true,
    message: 'Privileged account request submitted and pending System Admin approval.',
    data: {
      user: pendingUser
    }
  });
});

export const login = asyncHandler(async (req, res) => {
  // Validate request body against Zod schema
  const validatedData = loginSchema.parse(req.body);

  const { user, token } = await AuthService.loginUser(validatedData, undefined, {
    ipAddress: req.ip || null
  });

  return res.status(200).json({
    success: true,
    message: 'Authentication successful.',
    data: {
      user,
      token
    }
  });
});

export const getMe = asyncHandler(async (req, res) => {
  // User ID is safely provided by authentication middleware
  const profile = await AuthService.getUserProfile(req.user.id);

  return res.status(200).json({
    success: true,
    message: 'Profile retrieved successfully.',
    data: {
      user: profile
    }
  });
});

export const updateCredentials = asyncHandler(async (req, res) => {
  const validatedData = updateCredentialsSchema.parse(req.body);
  const updatedUser = await AuthService.updateCredentials(req.user.id, validatedData, undefined, {
    ipAddress: req.ip || null
  });

  return res.status(200).json({
    success: true,
    message: 'Login credentials updated successfully.',
    data: {
      user: updatedUser
    }
  });
});
