import fs from 'fs';
import {
  createComplaintSchema,
  assignComplaintSchema,
  updateStatusSchema,
  queryComplaintSchema
} from '../utils/complaint-validation.js';
import { ComplaintService } from '../services/complaint.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import { removeUploadedFiles } from '../middleware/upload.js';
import { isSameCanonicalRole, normalizeCanonicalRole } from '../utils/roles.js';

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
  const uploadedFiles = Array.isArray(req.files) ? req.files : [];

  // Students, Faculty (Staff), and HODs can submit complaints
  if (!isSameCanonicalRole(req.user.role, ['Student', 'Faculty', 'HOD'])) {
    await removeUploadedFiles(uploadedFiles);
    throw new ApiError(403, 'Access denied. Only Student, Faculty, and HOD accounts can submit complaints.');
  }

  try {
    const rawBody = { ...(req.body || {}) };
    if (typeof rawBody.category_id === 'string' && /^\d+$/.test(rawBody.category_id.trim())) {
      rawBody.category_id = Number(rawBody.category_id.trim());
    }
    if (typeof rawBody.department_id === 'string') {
      if (rawBody.department_id.trim() === '') {
        delete rawBody.department_id;
      } else if (/^\d+$/.test(rawBody.department_id.trim())) {
        rawBody.department_id = Number(rawBody.department_id.trim());
      }
    }
    if (rawBody.isConfidential !== undefined && rawBody.is_confidential === undefined) {
      rawBody.is_confidential = rawBody.isConfidential;
    }
    delete rawBody.isConfidential;
    if (typeof rawBody.is_confidential === 'string') {
      rawBody.is_confidential = rawBody.is_confidential.trim().toLowerCase() === 'true';
    } else if (rawBody.is_confidential !== undefined) {
      rawBody.is_confidential = Boolean(rawBody.is_confidential);
    }
    if (typeof rawBody.requested_deadline === 'string' && rawBody.requested_deadline.trim() === '') {
      delete rawBody.requested_deadline;
    }

    const validatedData = createComplaintSchema.parse(rawBody);
    validatedData._reporterRole = normalizeCanonicalRole(req.user.role) || 'Student';
    const complaint = await ComplaintService.createComplaint(
      req.user.id,
      validatedData,
      req.ip,
      undefined,
      uploadedFiles
    );

    return res.status(201).json({
      success: true,
      message: 'Complaint submitted successfully.',
      data: {
        complaint
      }
    });
  } catch (err) {
    await removeUploadedFiles(uploadedFiles);
    throw err;
  }
});

export const downloadAttachment = asyncHandler(async (req, res) => {
  const complaintId = parseIdParam(req);
  const attachmentId = parseInt(req.params.attachmentId, 10);
  if (isNaN(attachmentId) || attachmentId <= 0) {
    throw new ApiError(400, 'Invalid attachment ID parameter. Must be a positive integer.');
  }

  const { attachment, filePath } = await ComplaintService.getComplaintAttachment(
    complaintId,
    attachmentId,
    req.user
  );

  res.setHeader('Content-Type', attachment.mime_type);
  res.setHeader('Content-Length', attachment.file_size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const safeFilename = String(attachment.original_filename || 'attachment').replace(/["\r\n]/g, '_');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);

  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Error streaming attachment file.' });
    }
  });
  stream.pipe(res);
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
