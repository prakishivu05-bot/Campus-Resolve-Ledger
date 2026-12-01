import fs from 'fs';
import { ResolutionService } from '../services/resolution.service.js';
import { asyncHandler } from '../utils/async-handler.js';
import { ApiError } from '../utils/errors.js';
import { removeUploadedFiles } from '../middleware/upload.js';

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
 * POST /api/complaints/:id/resolutions
 * Submits resolution proposal with verified evidence attachments.
 * Accessible to Staff actively assigned to the complaint.
 */
export const submit = asyncHandler(async (req, res) => {
  if (req.user.role !== 'Staff') {
    if (req.files) await removeUploadedFiles(req.files);
    throw ApiError.forbidden('Access denied. Only registered Staff members can submit resolutions.');
  }

  const complaintId = parseIdParam(req, 'id');

  try {
    const result = await ResolutionService.submitResolution(
      complaintId,
      req.body,
      req.files || [],
      req.user,
      req.ip
    );

    return res.status(201).json({
      success: true,
      message: 'Resolution submitted successfully with evidence. Awaiting student verification.',
      data: {
        resolution: result
      }
    });
  } catch (err) {
    if (req.files) {
      await removeUploadedFiles(req.files);
    }
    throw err;
  }
});

/**
 * GET /api/complaints/:id/resolutions
 * Retrieves chronological resolution history for a complaint.
 * Role-scoped visibility: Student owner, actively assigned Staff, HOD, Administrator.
 */
export const getForComplaint = asyncHandler(async (req, res) => {
  const complaintId = parseIdParam(req, 'id');
  const resolutions = await ResolutionService.getResolutionsForComplaint(
    complaintId,
    req.user
  );

  return res.status(200).json({
    success: true,
    data: {
      resolutions
    }
  });
});

/**
 * GET /api/resolutions/:id
 * Retrieves individual resolution details, evidence metadata, and verification history.
 * Role-scoped visibility: Student owner, actively assigned Staff, HOD, Administrator.
 */
export const getById = asyncHandler(async (req, res) => {
  const resolutionId = parseIdParam(req, 'id');
  const resolution = await ResolutionService.getResolutionById(
    resolutionId,
    req.user
  );

  return res.status(200).json({
    success: true,
    data: {
      resolution
    }
  });
});

/**
 * GET /api/resolutions/:id/attachments/:attachmentId
 * Authenticated evidence file download.
 * Validates complaint-level authorization and streams private evidence file safely.
 */
export const downloadAttachment = asyncHandler(async (req, res) => {
  const resolutionId = parseIdParam(req, 'id');
  const attachmentId = parseIdParam(req, 'attachmentId');

  const { attachment, filePath } = await ResolutionService.getEvidenceAttachment(
    resolutionId,
    attachmentId,
    req.user
  );

  res.setHeader('Content-Type', attachment.mime_type);
  res.setHeader('Content-Length', attachment.file_size);
  const safeFilename = attachment.original_filename.replace(/["\r\n]/g, '_');
  res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);

  const stream = fs.createReadStream(filePath);
  stream.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: 'Error streaming evidence file.' });
    }
  });
  stream.pipe(res);
});

/**
 * POST /api/resolutions/:id/verify
 * Allows the complaint-owning Student to accept or dispute a submitted resolution.
 * Acceptance closes the complaint; dispute reopens the complaint.
 */
export const verify = asyncHandler(async (req, res) => {
  const resolutionId = parseIdParam(req, 'id');

  const result = await ResolutionService.verifyResolution(
    resolutionId,
    req.body,
    req.user,
    req.ip
  );

  const message =
    result.verification.verification_status === 'accepted'
      ? 'Resolution accepted and complaint successfully closed.'
      : 'Resolution disputed and complaint reopened for staff investigation.';

  return res.status(200).json({
    success: true,
    message,
    data: result
  });
});
