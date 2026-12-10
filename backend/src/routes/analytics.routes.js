/**
 * Analytics Routes
 * All endpoints require authentication. Role checks are enforced in the controller.
 */

import { Router } from 'express';
import pool from '../config/database.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorizeRoles } from '../middleware/authorize.js';
import { asyncHandler } from '../utils/async-handler.js';
import {
  studentAnalytics,
  staffAnalytics,
  hodAnalytics,
  adminAnalytics,
} from '../controllers/analytics.controller.js';
import { ReportingService } from '../services/reporting.service.js';

const router = Router();

// Public aggregate stats for Landing Page (no PII, real DB counts only)
router.get(
  '/public-stats',
  asyncHandler(async (_req, res) => {
    const [[row]] = await pool.query(
      `SELECT
        COUNT(*) AS total_complaints,
        SUM(CASE WHEN status IN ('resolved', 'closed') THEN 1 ELSE 0 END) AS resolved_complaints,
        SUM(CASE WHEN status IN ('submitted', 'admin_verified', 'hod_verified', 'assigned', 'in_progress', 'awaiting_verification', 'management_pending') THEN 1 ELSE 0 END) AS active_complaints
       FROM complaints`
    );
    const [[deptRow]] = await pool.query('SELECT COUNT(*) AS active_departments FROM departments WHERE is_active = TRUE');
    res.status(200).json({
      success: true,
      data: {
        total_complaints: Number(row?.total_complaints || 0),
        resolved_complaints: Number(row?.resolved_complaints || 0),
        active_complaints: Number(row?.active_complaints || 0),
        active_departments: Number(deptRow?.active_departments || 0)
      }
    });
  })
);

// All remaining analytics routes require a valid JWT
router.use(authenticate);

// GET /api/analytics/faculty-admin
router.get(
  '/faculty-admin',
  authorizeRoles('Faculty Admin'),
  asyncHandler(async (_req, res) => {
    const [[row]] = await pool.query(
      `SELECT
        COUNT(*) AS total_complaints,
        SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS pending_verification,
        SUM(CASE WHEN status = 'clarification_requested' THEN 1 ELSE 0 END) AS clarification_requested,
        SUM(CASE WHEN status = 'admin_verified' THEN 1 ELSE 0 END) AS forwarded_to_hod,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected
       FROM complaints`
    );
    res.status(200).json({ success: true, data: row || {} });
  })
);

// GET /api/analytics/management
router.get(
  '/management',
  authorizeRoles('Management'),
  asyncHandler(async (_req, res) => {
    const [[row]] = await pool.query(
      `SELECT
        COUNT(*) AS total_requests,
        SUM(CASE WHEN decision = 'pending' THEN 1 ELSE 0 END) AS pending_requests,
        SUM(CASE WHEN decision = 'approved' THEN 1 ELSE 0 END) AS approved_requests,
        SUM(CASE WHEN decision = 'rejected' THEN 1 ELSE 0 END) AS rejected_requests,
        SUM(CASE WHEN decision = 'clarification_requested' THEN 1 ELSE 0 END) AS clarification_requests
       FROM management_requests`
    );
    res.status(200).json({ success: true, data: row || {} });
  })
);

// GET /api/analytics/student
router.get('/student', studentAnalytics);

// GET /api/analytics/staff
router.get('/staff', staffAnalytics);

// GET /api/analytics/hod
router.get('/hod', hodAnalytics);

// GET /api/analytics/admin[?date_from=YYYY-MM-DD&date_to=YYYY-MM-DD]
router.get('/admin', adminAnalytics);

// GET /api/analytics/reports?period=daily|monthly|yearly|custom
router.get(
  '/reports',
  authorizeRoles('HOD', 'Management', 'Faculty Admin', 'System Admin'),
  asyncHandler(async (req, res) => {
    const report = await ReportingService.getUnifiedReport(req.user, req.query);
    res.status(200).json({ success: true, data: report });
  })
);

// GET /api/analytics/reports/export.csv
router.get(
  '/reports/export.csv',
  authorizeRoles('HOD', 'Management', 'Faculty Admin', 'System Admin'),
  asyncHandler(async (req, res) => {
    const { filename, csv } = await ReportingService.exportCsvReport(req.user, req.query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csv);
  })
);

export default router;
