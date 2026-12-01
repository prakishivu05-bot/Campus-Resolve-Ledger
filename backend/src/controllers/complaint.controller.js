import {
  createComplaintSchema,
  assignComplaintSchema,
  updateStatusSchema,
  queryComplaintSchema
} from '../utils/complaint-validation.js';
import { ComplaintService } from '../services/complaint.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';

/**
 * Validates and parses positive integer ID from request params.
 */
function parseIdParam(req) {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id) || id <= 0) {
    throw new ApiError(400, 'Invalid complaint ID parameter. Must be a positive integer.');
  }
  return id;
}

export const create = asyncHandler(async (req, res) => {
  // Only students can submit complaints
  if (req.user.role !== 'Student') {
    throw new ApiError(403, 'Access denied. Only registered Students can submit complaints.');
  }

  const validatedData = createComplaintSchema.parse(req.body);
  const complaint = await ComplaintService.createComplaint(req.user.id, validatedData, req.ip);

  return res.status(201).json({
    success: true,
    message: 'Complaint submitted successfully.',
    data: {
      complaint
    }
  });
});

export const list = asyncHandler(async (req, res) => {
  const queryParams = queryComplaintSchema.parse(req.query);
  const result = await ComplaintService.getComplaints(req.user, queryParams);

  return res.status(200).json({
    success: true,
    message: 'Complaints retrieved successfully.',
    data: result.complaints,
    pagination: result.pagination
  });
});

export const getById = asyncHandler(async (req, res) => {
  const complaintId = parseIdParam(req);
  const complaint = await ComplaintService.getComplaintById(complaintId, req.user);

  return res.status(200).json({
    success: true,
    message: 'Complaint details retrieved successfully.',
    data: {
      complaint
    }
  });
});

export const assign = asyncHandler(async (req, res) => {
  // Only Admin or Department Head can assign complaints
  if (req.user.role !== 'Administrator' && req.user.role !== 'Department Head') {
    throw new ApiError(403, 'Access denied. Only Administrators and Department Heads can assign complaints.');
  }

  const complaintId = parseIdParam(req);
  const validatedData = assignComplaintSchema.parse(req.body);

  const assignmentResult = await ComplaintService.assignComplaint(
    complaintId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(200).json({
    success: true,
    message: assignmentResult.is_reassignment
      ? 'Complaint reassigned successfully.'
      : 'Complaint assigned successfully.',
    data: assignmentResult
  });
});

export const updateStatus = asyncHandler(async (req, res) => {
  // Students cannot update status directly
  if (req.user.role === 'Student') {
    throw new ApiError(403, 'Access denied. Students cannot update complaint statuses directly.');
  }

  const complaintId = parseIdParam(req);
  const validatedData = updateStatusSchema.parse(req.body);

  const updateResult = await ComplaintService.updateComplaintStatus(
    complaintId,
    validatedData,
    req.user,
    req.ip
  );

  return res.status(200).json({
    success: true,
    message: `Complaint status updated to '${updateResult.new_status}' successfully.`,
    data: updateResult
  });
});
