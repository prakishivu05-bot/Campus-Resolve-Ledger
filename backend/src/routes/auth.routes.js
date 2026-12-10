import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// Reusable rate limiter factory with test-environment bypass
const createRateLimiter = (windowMs, max, message, extraOptions = {}) =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        message
      });
    },
    ...extraOptions
  });

// Login rate limiter: max 10 failed attempts per 15 minutes per IP (successful logins do not consume quota)
const loginLimiter = createRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many login attempts from this IP. Please try again after 15 minutes.',
  { skipSuccessfulRequests: true }
);

// Registration rate limiter: max 10 registrations per hour per IP (anti-spam protection)
const registerLimiter = createRateLimiter(
  60 * 60 * 1000,
  10,
  'Too many registration attempts from this IP. Please try again later.'
);

// Public routes
router.post('/register', registerLimiter, authController.register);
router.post('/register-faculty', registerLimiter, authController.registerFaculty);
router.post('/register-privileged', registerLimiter, authController.registerPrivileged);
router.post('/login', loginLimiter, authController.login);

// Authenticated user profile & credentials update
router.get('/me', authenticate, authController.getMe);
router.patch('/me', authenticate, authController.updateCredentials);
router.patch('/credentials', authenticate, authController.updateCredentials);

// Protected demonstration route for role authorization verification
router.get(
  '/admin-check',
  authenticate,
  authorizeRoles('Administrator'),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: 'Administrator authorization confirmed.',
      data: {
        userId: req.user.id,
        role: req.user.role
      }
    });
  }
);

export default router;
