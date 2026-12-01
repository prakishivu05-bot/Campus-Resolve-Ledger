/**
 * Analytics Controller
 * Delegates to AnalyticsService; all authorization derived from req.user.
 */

import { z } from 'zod';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import {
  getStudentAnalytics,
  getStaffAnalytics,
  getHodAnalytics,
  getAdminAnalytics,
} from '../services/analytics.service.js';

// ISO date validation schema (optional query params for admin)
const adminQuerySchema = z.object({
  date_from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_from must be YYYY-MM-DD')
    .optional(),
  date_to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'date_to must be YYYY-MM-DD')
    .optional(),
}).refine(
  (data) => {
    if (data.date_from && data.date_to) {
      return data.date_from <= data.date_to;
    }
    return true;
  },
  { message: 'date_from must not be later than date_to' }
);

// GET /api/analytics/student — Student role only
export const studentAnalytics = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Student') {
    throw new ApiError(403, 'Access denied. Student role required.');
  }

  const data = await getStudentAnalytics(req.user.id);

  return res.status(200).json({
    success: true,
    message: 'Student analytics retrieved successfully.',
    data,
  });
});

// GET /api/analytics/staff — Staff role only
export const staffAnalytics = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Staff') {
    throw new ApiError(403, 'Access denied. Staff role required.');
  }

  const data = await getStaffAnalytics(req.user.id);

  return res.status(200).json({
    success: true,
    message: 'Staff analytics retrieved successfully.',
    data,
  });
});

// GET /api/analytics/hod — Department Head only
export const hodAnalytics = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Department Head') {
    throw new ApiError(403, 'Access denied. Department Head role required.');
  }

  if (!req.user.department_id) {
    throw new ApiError(422, 'Department Head account has no associated department.');
  }

  const data = await getHodAnalytics(req.user.id, req.user.department_id);

  return res.status(200).json({
    success: true,
    message: 'HOD analytics retrieved successfully.',
    data,
  });
});

// GET /api/analytics/admin — Administrator only
export const adminAnalytics = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Administrator') {
    throw new ApiError(403, 'Access denied. Administrator role required.');
  }

  const parseResult = adminQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    const firstIssue = parseResult.error?.issues?.[0] || parseResult.error?.errors?.[0];
    throw new ApiError(400, firstIssue?.message || 'Invalid query parameters.');
  }

  const data = await getAdminAnalytics(parseResult.data);

  return res.status(200).json({
    success: true,
    message: 'Admin analytics retrieved successfully.',
    data,
  });
});
