import { registerSchema, loginSchema } from '../utils/validation.js';
import { AuthService } from '../services/auth.service.js';
import { asyncHandler } from '../utils/async-handler.js';

/**
 * Controller handling authentication endpoints.
 */
export const register = asyncHandler(async (req, res) => {
  // Validate request body against strict Zod schema
  const validatedData = registerSchema.parse(req.body);

  const newStudent = await AuthService.registerStudent(validatedData);

  return res.status(201).json({
    success: true,
    message: 'Student account registered successfully.',
    data: {
      user: newStudent
    }
  });
});

export const login = asyncHandler(async (req, res) => {
  // Validate request body against Zod schema
  const validatedData = loginSchema.parse(req.body);

  const { user, token } = await AuthService.loginUser(validatedData);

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
