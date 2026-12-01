import express from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  listNotifications,
  getUnreadCount,
  markOneAsRead,
  markAllAsRead
} from '../controllers/notification.controller.js';

const router = express.Router();

// All notification routes strictly require authentication
router.use(authenticate);

// List notifications & unread count
router.get('/', listNotifications);
router.get('/unread-count', getUnreadCount);

// Mark read actions
router.patch('/mark-all-read', markAllAsRead);
router.patch('/:id/read', markOneAsRead);

export default router;
