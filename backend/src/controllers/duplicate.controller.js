import { DuplicateDetectionService } from '../services/duplicate-detection.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';

function parsePositiveId(raw) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw ApiError.badRequest('Invalid complaint ID parameter.');
  }
  return id;
}

export const detectForDraft = asyncHandler(async (req, res) => {
  const result = await DuplicateDetectionService.detectForDraft(req.body, req.user);
  return res.status(200).json({
    success: true,
    data: result
  });
});

export const detectForComplaint = asyncHandler(async (req, res) => {
  const complaintId = parsePositiveId(req.params.id);
  const result = await DuplicateDetectionService.detectForComplaint(complaintId, req.user);
  return res.status(200).json({
    success: true,
    data: result
  });
});

export const recordReview = asyncHandler(async (req, res) => {
  const complaintId = parsePositiveId(req.params.id);
  const result = await DuplicateDetectionService.recordDuplicateReview(
    complaintId,
    req.body,
    req.user,
    req.ip || null
  );
  return res.status(200).json({
    success: true,
    message: 'Duplicate review decision recorded.',
    data: { review: result }
  });
});

export const getReviewHistory = asyncHandler(async (req, res) => {
  const complaintId = parsePositiveId(req.params.id);
  const result = await DuplicateDetectionService.getDuplicateReviewHistory(complaintId, req.user);
  return res.status(200).json({
    success: true,
    data: result
  });
});
