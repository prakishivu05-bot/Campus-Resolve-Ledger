import { NotificationService } from '../services/notification.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';

function parseNotificationId(req) {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    throw new ApiError(400, 'Invalid notification ID. Must be a positive integer.');
  }
  return id;
}

/**
 * GET /api/notifications
 * Retrieves paginated notifications for the authenticated user.
 */
export const listNotifications = asyncHandler(async (req, res) => {
  const result = await NotificationService.getUserNotifications(req.user.id, req.query);

  return res.status(200).json({
    success: true,
    data: result
  });
});

/**
 * GET /api/notifications/unread-count
 * Returns unread notification count for the authenticated user.
 */
export const getUnreadCount = asyncHandler(async (req, res) => {
  const result = await NotificationService.getUnreadCount(req.user.id);

  return res.status(200).json({
    success: true,
    data: result
  });
});

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read.
 */
export const markOneAsRead = asyncHandler(async (req, res) => {
  const notificationId = parseNotificationId(req);
  const notification = await NotificationService.markAsRead(notificationId, req.user.id);

  return res.status(200).json({
    success: true,
    message: 'Notification marked as read.',
    data: {
      notification
    }
  });
});

/**
 * PATCH /api/notifications/mark-all-read
 * Marks all unread notifications for the authenticated user as read.
 */
export const markAllAsRead = asyncHandler(async (req, res) => {
  const result = await NotificationService.markAllAsRead(req.user.id);

  return res.status(200).json({
    success: true,
    message: 'All notifications marked as read.',
    data: result
  });
});
