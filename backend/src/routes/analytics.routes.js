/**
 * Analytics Routes
 * All endpoints require authentication. Role checks are enforced in the controller.
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  studentAnalytics,
  staffAnalytics,
  hodAnalytics,
  adminAnalytics,
} from '../controllers/analytics.controller.js';

const router = Router();

// All analytics routes require a valid JWT
router.use(authenticate);

// GET /api/analytics/student
router.get('/student', studentAnalytics);

// GET /api/analytics/staff
router.get('/staff', staffAnalytics);

// GET /api/analytics/hod
router.get('/hod', hodAnalytics);

// GET /api/analytics/admin[?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD]
router.get('/admin', adminAnalytics);

export default router;
