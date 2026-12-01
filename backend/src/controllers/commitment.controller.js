import {
  createCommitmentSchema,
  updateCommitmentStatusSchema
} from '../utils/commitment-validation.js';
import { CommitmentService } from '../services/commitment.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';

/**
 * Validates and parses positive integer ID from request params.
 */
function parseIdParam(req, paramName = 'id') {
  const id = parseInt(req.params[paramName], 10);
  if (isNaN(id) || id <= 0) {
    throw new ApiError(400, `Invalid ${paramName} parameter. Must be a positive integer.`);
  }
  return id;
}

/**
 * POST /api/complaints/:id/commitments
 * Creates a formal commitment for a complaint.
 */
export const createForComplaint = asyncHandler(async (req, res) => {
  if (req.user.role === 'Student') {
    throw new ApiError(403, 'Access denied. Students cannot create commitments.');
  }

  const complaintId = parseIdParam(req, 'id');
  const validatedData = createCommitmentSchema.parse(req.body);

  const commitment = await CommitmentService.createCommitment(
    complaintId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(201).json({
    success: true,
    message: 'Commitment created successfully.',
    data: {
      commitment
    }
  });
});

/**
 * GET /api/complaints/:id/commitments
 * Retrieves all commitments associated with a complaint.
 */
export const listForComplaint = asyncHandler(async (req, res) => {
  const complaintId = parseIdParam(req, 'id');
  const commitments = await CommitmentService.getCommitmentsForComplaint(complaintId, req.user);

  return res.status(200).json({
    success: true,
    message: 'Commitments retrieved successfully.',
    data: commitments
  });
});

/**
 * GET /api/commitments/:id
 * Retrieves detailed commitment information.
 */
export const getById = asyncHandler(async (req, res) => {
  const commitmentId = parseIdParam(req, 'id');
  const commitment = await CommitmentService.getCommitmentById(commitmentId, req.user);

  return res.status(200).json({
    success: true,
    message: 'Commitment details retrieved successfully.',
    data: {
      commitment
    }
  });
});

/**
 * PATCH /api/commitments/:id/status
 * Updates the commitment status according to lifecycle rules.
 */
export const updateStatus = asyncHandler(async (req, res) => {
  if (req.user.role === 'Student') {
    throw new ApiError(403, 'Access denied. Students cannot update commitment status.');
  }

  const commitmentId = parseIdParam(req, 'id');
  const validatedData = updateCommitmentStatusSchema.parse(req.body);

  const result = await CommitmentService.updateCommitmentStatus(
    commitmentId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(200).json({
    success: true,
    message: 'Commitment status updated successfully.',
    data: result
  });
});
