import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import * as authController from '../controllers/auth.controller.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';

const router = Router();

// Reusable rate limiter factory with test-environment bypass
const createRateLimiter = (windowMs, max, message) =>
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
    }
  });

// Login rate limiter: max 10 attempts per 15 minutes per IP
const loginLimiter = createRateLimiter(
  15 * 60 * 1000,
  10,
  'Too many login attempts from this IP. Please try again after 15 minutes.'
);

// Registration rate limiter: max 10 registrations per hour per IP (anti-spam protection)
const registerLimiter = createRateLimiter(
  60 * 60 * 1000,
  10,
  'Too many registration attempts from this IP. Please try again later.'
);

// Public routes
router.post('/register', registerLimiter, authController.register);
router.post('/login', loginLimiter, authController.login);

// Authenticated user profile
router.get('/me', authenticate, authController.getMe);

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
