import {
  requestExtensionSchema,
  approveExtensionSchema,
  rejectExtensionSchema,
  queryExtensionSchema
} from '../utils/extension-validation.js';
import { ExtensionService } from '../services/extension.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import { isFacultyRole } from '../utils/roles.js';

/**
 * Validates and parses positive integer ID from request params.
 */
function parseIdParam(req, paramName = 'id') {
  const id = parseInt(req.params[paramName], 10);
  if (isNaN(id) || id <= 0) {
    throw ApiError.badRequest(`Invalid ${paramName} parameter. Must be a positive integer.`);
  }
  return id;
}

/**
 * POST /api/commitments/:id/extensions
 * Submits a deadline extension request for an active commitment (Staff only).
 */
export const requestExtension = asyncHandler(async (req, res) => {
  if (!isFacultyRole(req.user.role)) {
    throw ApiError.forbidden('Access denied. Only Staff members can submit deadline extension requests.');
  }

  const commitmentId = parseIdParam(req, 'id');
  const validatedData = requestExtensionSchema.parse(req.body);

  const extension = await ExtensionService.requestExtension(
    commitmentId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(201).json({
    success: true,
    message: 'Deadline extension requested successfully.',
    data: {
      extension
    }
  });
});

/**
 * GET /api/commitments/:id/extensions
 * Retrieves all extension history for a commitment (Role-scoped access).
 */
export const listForCommitment = asyncHandler(async (req, res) => {
  const commitmentId = parseIdParam(req, 'id');
  const extensions = await ExtensionService.getExtensionsForCommitment(commitmentId, req.user);

  return res.status(200).json({
    success: true,
    message: 'Extension history retrieved successfully.',
    data: {
      extensions
    }
  });
});

/**
 * GET /api/extensions
 * Retrieves the deadline extension review queue with filters and pagination (HOD & Admin only).
 */
export const getReviewQueue = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Department Head' && req.user.role !== 'Administrator') {
    throw ApiError.forbidden(
      'Access denied. Only Department Heads and Administrators can view the review queue.'
    );
  }

  const validatedQuery = queryExtensionSchema.parse(req.query);
  const result = await ExtensionService.getReviewQueue(validatedQuery, req.user);

  return res.status(200).json({
    success: true,
    message: 'Extension review queue retrieved successfully.',
    data: result.extensions,
    pagination: result.pagination
  });
});

/**
 * GET /api/extensions/:id
 * Retrieves individual deadline extension details (Role-scoped access).
 */
export const getById = asyncHandler(async (req, res) => {
  const extensionId = parseIdParam(req, 'id');
  const extension = await ExtensionService.getExtensionById(extensionId, req.user);

  return res.status(200).json({
    success: true,
    message: 'Extension details retrieved successfully.',
    data: {
      extension
    }
  });
});

/**
 * POST /api/extensions/:id/approve
 * Approves a pending deadline extension request (HOD & Admin only).
 */
export const approve = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Department Head' && req.user.role !== 'Administrator') {
    throw ApiError.forbidden(
      'Access denied. Only Department Heads and Administrators can approve extension requests.'
    );
  }

  const extensionId = parseIdParam(req, 'id');
  const validatedData = approveExtensionSchema.parse(req.body || {});

  const extension = await ExtensionService.approveExtension(
    extensionId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(200).json({
    success: true,
    message: 'Deadline extension approved successfully.',
    data: {
      extension
    }
  });
});

/**
 * POST /api/extensions/:id/reject
 * Rejects a pending deadline extension request with mandatory remarks (HOD & Admin only).
 */
export const reject = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Department Head' && req.user.role !== 'Administrator') {
    throw ApiError.forbidden(
      'Access denied. Only Department Heads and Administrators can reject extension requests.'
    );
  }

  const extensionId = parseIdParam(req, 'id');
  const validatedData = rejectExtensionSchema.parse(req.body || {});

  const extension = await ExtensionService.rejectExtension(
    extensionId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(200).json({
    success: true,
    message: 'Deadline extension rejected successfully.',
    data: {
      extension
    }
  });
});
