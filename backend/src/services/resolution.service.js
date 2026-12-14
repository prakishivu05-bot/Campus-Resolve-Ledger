import path from 'path';
import crypto from 'crypto';
import fs from 'fs';
import pool from '../config/database.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { ApiError } from '../utils/errors.js';
import { isHodRole, isSameCanonicalRole } from '../utils/roles.js';
import {
  detectVerifiedMimeType,
  removeUploadedFiles,
  ALLOWED_EVIDENCE_TYPES,
  MIME_TO_CANONICAL_EXT,
  RESOLUTION_UPLOAD_DIR
} from '../middleware/upload.js';
import {
  submitResolutionSchema,
  verifyResolutionSchema
} from '../utils/resolution-validation.js';

// Test-only failure injection hook for verification transaction rollback audits
let testFailureHook = null;

export class ResolutionService {
  /**
   * Submits a formal resolution with verified evidence attachments for an assigned complaint.
   * Runs in an atomic transaction; rolls back all DB mutations and purges newly uploaded files on error.
   *
   * @param {number} complaintId - Target complaint ID.
   * @param {object} resolutionData - { resolution_description, commitment_id }
   * @param {Array<object>} files - Uploaded multer file objects.
   * @param {object} user - Authenticated user context ({ id, role, department_id }).
   * @param {string|null} ipAddress - Request IP address.
   * @param {object} [dbPool] - Database pool.
   */
  static async submitResolution(
    complaintId,
    resolutionData,
    files = [],
    user,
    ipAddress = null,
    dbPool = pool
  ) {
    // 1. Role validation: Staff only
    if (user.role !== 'Staff') {
      await removeUploadedFiles(files);
      throw ApiError.forbidden('Access denied. Only registered Staff members can submit resolutions.');
    }

    // 2. Payload validation
    let parsedData;
    try {
      parsedData = submitResolutionSchema.parse(resolutionData);
    } catch (parseErr) {
      await removeUploadedFiles(files);
      throw parseErr;
    }
    const { resolution_description, commitment_id } = parsedData;

    // 3. Evidence files count validation
    if (files.length > 5) {
      await removeUploadedFiles(files);
      throw ApiError.badRequest('Maximum 5 evidence files are permitted per resolution submission.');
    }

    // 4. Magic number / content signature validation & filename hardening for all uploaded files
    const verifiedFiles = [];
    try {
      for (const file of files) {
        // Enforce 10MB limit per file
        if (file.size > 10 * 1024 * 1024) {
          throw ApiError.badRequest(`File '${file.originalname}' exceeds the maximum allowed size of 10 MB.`);
        }

        // Validate original filename: no control characters
        if (/[\x00-\x1f\x7f]/.test(file.originalname)) {
          throw ApiError.badRequest('Original filename contains invalid control characters.');
        }

        // Validate original filename length: max 255 chars
        if (file.originalname.length > 255) {
          throw ApiError.badRequest('Original filename exceeds maximum allowed length of 255 characters.');
        }

        // Sanitize path separators (/ and \) from original filename
        const pathSegments = file.originalname.split(/[\\/]/).filter(Boolean);
        const rawBasename = pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] : 'unnamed_file';
        const sanitizedOriginalName = rawBasename.replace(/[\/\\]/g, '_').trim() || 'unnamed_file';

        // Extract supplied extension from the original filename
        const suppliedExt = path.extname(sanitizedOriginalName).toLowerCase();

        // Verify magic bytes on disk
        const verifiedMime = await detectVerifiedMimeType(file.path);

        // Verify supplied extension matches detected MIME type
        const allowedExtensionsForMime = ALLOWED_EVIDENCE_TYPES[verifiedMime] || [];
        if (!suppliedExt || !allowedExtensionsForMime.includes(suppliedExt)) {
          throw ApiError.badRequest(
            `File extension '${suppliedExt}' does not match detected file signature '${verifiedMime}'.`
          );
        }

        // Generate stored extension strictly from verified MIME type (never untrusted extension)
        const canonicalExt = MIME_TO_CANONICAL_EXT[verifiedMime] || '.bin';

        // Ensure stored filename uses a UUID and canonical extension
        const rawStoredBasename = path.basename(file.filename, path.extname(file.filename)) || crypto.randomUUID();
        const baseStoredName = rawStoredBasename.replace(/\.upload$/, '');
        const storedFilename = `${baseStoredName}${canonicalExt}`;
        const finalDiskPath = path.join(RESOLUTION_UPLOAD_DIR, storedFilename);

        if (file.path !== finalDiskPath) {
          await fs.promises.rename(file.path, finalDiskPath);
          file.path = finalDiskPath;
          file.filename = storedFilename;
        }

        const relativeStoragePath = `uploads/resolutions/${storedFilename}`;

        verifiedFiles.push({
          original_filename: sanitizedOriginalName,
          stored_filename: storedFilename,
          mime_type: verifiedMime,
          file_size: file.size,
          storage_path: relativeStoragePath,
          path: finalDiskPath
        });
      }
    } catch (validationErr) {
      // Purge all files uploaded in this request on validation error
      await removeUploadedFiles(files);
      throw validationErr;
    }

    // 5. Database transaction execution
    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 5a. Inspect and lock target complaint with active assignment
      const [complaints] = await connection.query(
        `SELECT 
          c.id, 
          c.complaint_code,
          c.student_id, 
          c.department_id, 
          c.status,
          ca.assigned_to AS current_assigned_to
         FROM complaints c
         LEFT JOIN complaint_assignments ca 
           ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
         WHERE c.id = ?
         FOR UPDATE`,
        [complaintId]
      );

      if (!complaints || complaints.length === 0) {
        throw ApiError.notFound('Complaint not found.');
      }

      const complaint = complaints[0];

      // 5b. Active staff assignment verification
      if (complaint.current_assigned_to !== user.id) {
        throw ApiError.forbidden(
          'Access denied. Staff members can only submit resolutions for complaints actively assigned to them.'
        );
      }

      // 5c. Prevent duplicate submitted resolution for the same complaint
      const [existingSubmitted] = await connection.query(
        `SELECT id 
         FROM resolutions 
         WHERE complaint_id = ? AND status = 'submitted' 
         FOR UPDATE`,
        [complaintId]
      );

      if (existingSubmitted && existingSubmitted.length > 0) {
        throw ApiError.conflict(
          'A resolution is already submitted and awaiting student verification for this complaint.'
        );
      }

      // 5d. Eligible complaint status check (assigned, in_progress, reopened)
      const eligibleStatuses = ['in_progress', 'assigned', 'reopened'];
      if (!eligibleStatuses.includes(complaint.status)) {
        throw ApiError.badRequest(
          `Cannot submit resolution for a complaint in '${complaint.status}' status. Complaint must be in assigned, in_progress, or reopened status.`
        );
      }

      // 5e. Optional commitment relationship validation
      let validatedCommitmentId = null;
      if (commitment_id) {
        const [commitments] = await connection.query(
          `SELECT id, complaint_id, responsible_user_id, status 
           FROM commitments 
           WHERE id = ? 
           FOR UPDATE`,
          [commitment_id]
        );

        if (!commitments || commitments.length === 0) {
          throw ApiError.badRequest('Specified commitment does not exist.');
        }

        const commitment = commitments[0];

        if (commitment.complaint_id !== complaint.id) {
          throw ApiError.badRequest('Specified commitment does not belong to this complaint.');
        }

        if (commitment.responsible_user_id !== user.id) {
          throw ApiError.forbidden('Staff member is not the responsible owner of the specified commitment.');
        }

        if (commitment.status !== 'active') {
          throw ApiError.badRequest(
            `Cannot link a commitment in '${commitment.status}' status. Only active commitments can be linked to a resolution.`
          );
        }

        validatedCommitmentId = commitment.id;
        // Business rule: Do NOT automatically mark commitment fulfilled.
      }

      // 5f. Insert resolution record
      const [resolutionResult] = await connection.query(
        `INSERT INTO resolutions (
          complaint_id,
          commitment_id,
          submitted_by,
          resolution_description,
          status,
          submitted_at
        ) VALUES (?, ?, ?, ?, 'submitted', CURRENT_TIMESTAMP)`,
        [complaintId, validatedCommitmentId, user.id, resolution_description.trim()]
      );

      const resolutionId = resolutionResult.insertId;

      // 5g. Insert attachment records
      const insertedAttachments = [];
      for (const file of verifiedFiles) {
        const [attachmentResult] = await connection.query(
          `INSERT INTO attachments (
            complaint_id,
            resolution_id,
            uploaded_by,
            original_filename,
            stored_filename,
            mime_type,
            file_size,
            storage_path,
            uploaded_at
          ) VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          [
            resolutionId,
            user.id,
            file.original_filename,
            file.stored_filename,
            file.mime_type,
            file.file_size,
            file.storage_path
          ]
        );

        insertedAttachments.push({
          id: attachmentResult.insertId,
          original_filename: file.original_filename,
          stored_filename: file.stored_filename,
          mime_type: file.mime_type,
          file_size: file.file_size,
          uploaded_at: new Date().toISOString()
        });
      }

      // 5h. Transition complaint status to 'awaiting_verification'
      const previousStatus = complaint.status;
      await connection.query(
        `UPDATE complaints 
         SET status = 'awaiting_verification', updated_at = CURRENT_TIMESTAMP 
         WHERE id = ?`,
        [complaintId]
      );

      // 5i. Insert complaint status history record
      await connection.query(
        `INSERT INTO complaint_status_history (
          complaint_id,
          previous_status,
          new_status,
          changed_by,
          remarks,
          changed_at
        ) VALUES (?, ?, 'awaiting_verification', ?, 'Resolution submitted with evidence for student verification', CURRENT_TIMESTAMP)`,
        [complaintId, previousStatus, user.id]
      );

      // 5j. Record audit log: resolution_submitted
      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'resolution',
        entityId: resolutionId,
        action: 'resolution_submitted',
        oldValues: null,
        newValues: {
          id: resolutionId,
          complaint_id: complaintId,
          commitment_id: validatedCommitmentId,
          submitted_by: user.id,
          evidence_count: verifiedFiles.length,
          previous_complaint_status: previousStatus,
          new_complaint_status: 'awaiting_verification'
        },
        ipAddress
      });

      // 5k. Record audit log: resolution_evidence_uploaded for each attachment
      for (const att of insertedAttachments) {
        await AuditService.logEvent(connection, {
          actorUserId: user.id,
          entityType: 'attachment',
          entityId: att.id,
          action: 'resolution_evidence_uploaded',
          oldValues: null,
          newValues: {
            id: att.id,
            resolution_id: resolutionId,
            original_filename: att.original_filename,
            mime_type: att.mime_type,
            file_size: att.file_size
          },
          ipAddress
        });
      }

      // Dispatch in-app notifications
      if (complaint.student_id && complaint.student_id !== user.id) {
        await NotificationService.createNotification(
          {
            recipient_user_id: complaint.student_id,
            complaint_id: complaintId,
            notification_type: 'resolution_submitted',
            title: 'Resolution Proof Submitted',
            message: `Staff has submitted a resolution for your complaint (${complaint.complaint_code}). Please review the evidence and verify or dispute the resolution.`
          },
          connection
        );
      }

      if (complaint.department_id) {
        const [deptRows] = await connection.query(
          'SELECT department_head_id FROM departments WHERE id = ?',
          [complaint.department_id]
        );
        const hodId = deptRows[0]?.department_head_id;
        if (hodId && hodId !== user.id && hodId !== complaint.student_id) {
          await NotificationService.createNotification(
            {
              recipient_user_id: hodId,
              complaint_id: complaintId,
              notification_type: 'resolution_submitted',
              title: 'Resolution Submitted in Department',
              message: `A resolution was submitted for complaint ${complaint.complaint_code}.`
            },
            connection
          );
        }
      }

      try {
        const [faRows] = await connection.query(
          `SELECT u.id FROM users u JOIN roles r ON u.role_id = r.id WHERE r.role_name = 'Faculty Admin' AND u.is_active = TRUE`
        );
        for (const fa of faRows || []) {
          if (Number(fa.id) !== Number(user.id) && Number(fa.id) !== Number(complaint.student_id)) {
            await NotificationService.createNotification(
              {
                recipient_user_id: fa.id,
                complaint_id: complaintId,
                notification_type: 'resolution_submitted',
                title: 'Resolution Submitted — Awaiting Student & HOD Confirmation',
                message: `Faculty submitted a resolution for complaint ${complaint.complaint_code}. Awaiting Student and HOD approval.`
              },
              connection
            );
          }
        }
      } catch {
        // Non-blocking notification dispatch
      }

      await connection.commit();

      return {
        id: resolutionId,
        complaint_id: complaintId,
        commitment_id: validatedCommitmentId,
        submitted_by: user.id,
        resolution_description: resolution_description.trim(),
        status: 'submitted',
        submitted_at: new Date().toISOString(),
        complaint_status: 'awaiting_verification',
        evidence: insertedAttachments
      };
    } catch (err) {
      await connection.rollback();
      // Remove only the files created by this request on transaction rollback
      await removeUploadedFiles(files);
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Helper to verify role-scoped complaint access.
   * - Student: Allowed only if they own the complaint (unauthorized receives 404 to prevent enumeration).
   * - Staff: Allowed only if actively assigned to the complaint (unassigned receives 403).
   * - Department Head: Allowed only within their department (outside receives 403).
   * - Administrator: Global access.
   */
  static async verifyComplaintAccess(connection, complaintId, user) {
    const [complaints] = await connection.query(
      `SELECT 
        c.id, 
        c.complaint_code,
        c.student_id, 
        c.department_id, 
        c.status,
        ca.assigned_to AS current_assigned_to
       FROM complaints c
       LEFT JOIN complaint_assignments ca 
         ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE c.id = ?`,
      [complaintId]
    );

    if (!complaints || complaints.length === 0) {
      throw ApiError.notFound('Complaint not found.');
    }

    const complaint = complaints[0];

    if (user.role === 'Student') {
      if (complaint.student_id !== user.id) {
        // Return 404 to prevent enumeration of complaints by students
        throw ApiError.notFound('Complaint not found.');
      }
    } else if (user.role === 'Staff') {
      if (complaint.current_assigned_to !== user.id) {
        throw ApiError.forbidden(
          'Access denied. Staff members can only view resolutions for complaints actively assigned to them.'
        );
      }
    } else if (user.role === 'Department Head') {
      if (complaint.department_id !== user.department_id) {
        throw ApiError.forbidden(
          'Access denied. Department Heads can only view resolutions within their department.'
        );
      }
    } else if (user.role === 'Administrator') {
      // Global access
    } else {
      throw ApiError.forbidden('Access denied.');
    }

    return complaint;
  }

  /**
   * Retrieves chronological resolution history for a complaint.
   * Scoped to Student owner, actively assigned Staff, HOD, and Administrator.
   *
   * @param {number} complaintId - Complaint ID.
   * @param {object} user - Authenticated user context.
   * @param {object} [dbPool] - Database pool.
   */
  static async getResolutionsForComplaint(complaintId, user, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      await this.verifyComplaintAccess(connection, complaintId, user);

      // Query all resolutions for the complaint in chronological order
      const [resolutions] = await connection.query(
        `SELECT 
          r.id,
          r.complaint_id,
          r.commitment_id,
          r.submitted_by,
          u.full_name AS submitter_name,
          u.email AS submitter_email,
          r.resolution_description,
          r.status,
          r.submitted_at
         FROM resolutions r
         JOIN users u ON r.submitted_by = u.id
         WHERE r.complaint_id = ?
         ORDER BY r.submitted_at ASC, r.id ASC`,
        [complaintId]
      );

      if (resolutions.length === 0) {
        return [];
      }

      const resolutionIds = resolutions.map((r) => r.id);

      // Query attachment metadata without exposing internal filesystem storage paths
      const [attachments] = await connection.query(
        `SELECT 
          id,
          resolution_id,
          original_filename,
          stored_filename,
          mime_type,
          file_size,
          uploaded_at
         FROM attachments
         WHERE resolution_id IN (?)
         ORDER BY id ASC`,
        [resolutionIds]
      );

      // Query verification records
      const [verifications] = await connection.query(
        `SELECT 
          rv.id,
          rv.resolution_id,
          rv.verified_by,
          u.full_name AS verifier_name,
          rv.verification_status,
          rv.remarks,
          rv.verified_at
         FROM resolution_verifications rv
         JOIN users u ON rv.verified_by = u.id
         WHERE rv.resolution_id IN (?)
         ORDER BY rv.verified_at ASC, rv.id ASC`,
        [resolutionIds]
      );

      // Group attachments by resolution_id
      const attachmentsByRes = {};
      for (const att of attachments) {
        if (!attachmentsByRes[att.resolution_id]) {
          attachmentsByRes[att.resolution_id] = [];
        }
        attachmentsByRes[att.resolution_id].push({
          id: att.id,
          original_filename: att.original_filename,
          stored_filename: att.stored_filename,
          mime_type: att.mime_type,
          file_size: Number(att.file_size),
          uploaded_at: att.uploaded_at
        });
      }

      // Group verifications by resolution_id
      const verificationsByRes = {};
      for (const v of verifications) {
        if (!verificationsByRes[v.resolution_id]) {
          verificationsByRes[v.resolution_id] = [];
        }
        verificationsByRes[v.resolution_id].push({
          id: v.id,
          verified_by: v.verified_by,
          verifier_name: v.verifier_name,
          verification_status: v.verification_status,
          remarks: v.remarks,
          verified_at: v.verified_at
        });
      }

      return resolutions.map((r) => {
        const submitterInfo = {
          id: r.submitted_by,
          full_name: r.submitter_name
        };
        // Privacy: Remove submitter email exposure from student-facing responses
        if (user.role !== 'Student') {
          submitterInfo.email = r.submitter_email;
        }

        return {
          id: r.id,
          complaint_id: r.complaint_id,
          commitment_id: r.commitment_id,
          submitted_by: submitterInfo,
          resolution_description: r.resolution_description,
          status: r.status,
          submitted_at: r.submitted_at,
          evidence: attachmentsByRes[r.id] || [],
          verifications: verificationsByRes[r.id] || []
        };
      });
    } finally {
      connection.release();
    }
  }

  /**
   * Retrieves an individual resolution by ID with evidence metadata and verification history.
   *
   * @param {number} resolutionId - Resolution ID.
   * @param {object} user - Authenticated user context.
   * @param {object} [dbPool] - Database pool.
   */
  static async getResolutionById(resolutionId, user, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      const [resolutions] = await connection.query(
        `SELECT 
          r.id,
          r.complaint_id,
          r.commitment_id,
          r.submitted_by,
          u.full_name AS submitter_name,
          u.email AS submitter_email,
          r.resolution_description,
          r.status,
          r.submitted_at
         FROM resolutions r
         JOIN users u ON r.submitted_by = u.id
         WHERE r.id = ?`,
        [resolutionId]
      );

      if (!resolutions || resolutions.length === 0) {
        throw ApiError.notFound('Resolution not found.');
      }

      const resolution = resolutions[0];
      await this.verifyComplaintAccess(connection, resolution.complaint_id, user);

      // Fetch evidence attachments metadata
      const [attachments] = await connection.query(
        `SELECT 
          id,
          original_filename,
          stored_filename,
          mime_type,
          file_size,
          uploaded_at
         FROM attachments
         WHERE resolution_id = ?
         ORDER BY id ASC`,
        [resolutionId]
      );

      // Fetch verifications
      const [verifications] = await connection.query(
        `SELECT 
          rv.id,
          rv.verified_by,
          u.full_name AS verifier_name,
          rv.verification_status,
          rv.remarks,
          rv.verified_at
         FROM resolution_verifications rv
         JOIN users u ON rv.verified_by = u.id
         WHERE rv.resolution_id = ?
         ORDER BY rv.verified_at ASC, rv.id ASC`,
        [resolutionId]
      );

      const submitterInfo = {
        id: resolution.submitted_by,
        full_name: resolution.submitter_name
      };
      // Privacy: Remove submitter email exposure from student-facing responses
      if (user.role !== 'Student') {
        submitterInfo.email = resolution.submitter_email;
      }

      return {
        id: resolution.id,
        complaint_id: resolution.complaint_id,
        commitment_id: resolution.commitment_id,
        submitted_by: submitterInfo,
        resolution_description: resolution.resolution_description,
        status: resolution.status,
        submitted_at: resolution.submitted_at,
        evidence: attachments.map((a) => ({
          id: a.id,
          original_filename: a.original_filename,
          stored_filename: a.stored_filename,
          mime_type: a.mime_type,
          file_size: Number(a.file_size),
          uploaded_at: a.uploaded_at
        })),
        verifications: verifications.map((v) => ({
          id: v.id,
          verified_by: v.verified_by,
          verifier_name: v.verifier_name,
          verification_status: v.verification_status,
          remarks: v.remarks,
          verified_at: v.verified_at
        }))
      };
    } finally {
      connection.release();
    }
  }

  /**
   * Retrieves a private evidence attachment file for secure download.
   * Enforces complaint-level authorization and verifies filesystem safety.
   *
   * @param {number} resolutionId - Resolution ID.
   * @param {number} attachmentId - Attachment ID.
   * @param {object} user - Authenticated user context.
   * @param {object} [dbPool] - Database pool.
   */
  static async getEvidenceAttachment(resolutionId, attachmentId, user, dbPool = pool) {
    const connection = await dbPool.getConnection();
    try {
      const [resolutions] = await connection.query(
        'SELECT id, complaint_id FROM resolutions WHERE id = ?',
        [resolutionId]
      );

      if (!resolutions || resolutions.length === 0) {
        throw ApiError.notFound('Resolution not found.');
      }

      const resolution = resolutions[0];
      await this.verifyComplaintAccess(connection, resolution.complaint_id, user);

      const [attachments] = await connection.query(
        `SELECT id, resolution_id, original_filename, stored_filename, mime_type, file_size, storage_path 
         FROM attachments 
         WHERE id = ? AND resolution_id = ?`,
        [attachmentId, resolutionId]
      );

      if (!attachments || attachments.length === 0) {
        throw ApiError.notFound('Evidence attachment not found.');
      }

      const attachment = attachments[0];

      // Safe path resolution: verify file is strictly inside RESOLUTION_UPLOAD_DIR
      const storedName = String(attachment.stored_filename || '');
      const rawStoragePath = String(attachment.storage_path || '');
      if (!storedName || storedName.includes('..') || /[\\/]/.test(storedName) || rawStoragePath.includes('..')) {
        throw ApiError.badRequest('Invalid storage path.');
      }
      const uploadDirWithSep = RESOLUTION_UPLOAD_DIR.endsWith(path.sep)
        ? RESOLUTION_UPLOAD_DIR
        : `${RESOLUTION_UPLOAD_DIR}${path.sep}`;
      const resolvedPath = path.resolve(RESOLUTION_UPLOAD_DIR, path.basename(storedName));
      if (!resolvedPath.startsWith(uploadDirWithSep)) {
        throw ApiError.badRequest('Invalid storage path.');
      }

      if (!fs.existsSync(resolvedPath)) {
        throw ApiError.notFound('Evidence file not found on server disk.');
      }

      return {
        attachment,
        filePath: resolvedPath
      };
    } finally {
      connection.release();
    }
  }

  /**
   * Student resolution verification (accept or dispute).
   * Runs in an atomic transaction with row locking (FOR UPDATE).
   * - Acceptance: resolution becomes 'accepted', complaint transitions to 'closed', closed_at is populated, status history and audits logged.
   * - Dispute: resolution becomes 'disputed', complaint transitions to 'reopened', dispute remarks stored in verification and status history, audit logged.
   *
   * @param {number} resolutionId - Resolution ID to verify.
   * @param {object} verificationData - { decision: 'accepted'|'disputed', remarks }
   * @param {object} user - Authenticated user context (Student only).
   * @param {string|null} ipAddress - Request IP.
   * @param {object} [dbPool] - Database pool.
   */
  static async verifyResolution(
    resolutionId,
    verificationData,
    user,
    ipAddress = null,
    dbPool = pool,
    options = {}
  ) {
    // 1. Role validation: Student only
    if (user.role !== 'Student') {
      throw ApiError.forbidden('Access denied. Only registered Students can verify resolutions.');
    }

    // 2. Payload validation
    const parsedData = verifyResolutionSchema.parse(verificationData);
    const { decision, remarks } = parsedData;

    // 3. Database transaction with row locking
    const connection = await dbPool.getConnection();
    await connection.beginTransaction();

    try {
      // 3a. Lock resolution row
      const [resolutions] = await connection.query(
        `SELECT id, complaint_id, status, submitted_by 
         FROM resolutions 
         WHERE id = ? 
         FOR UPDATE`,
        [resolutionId]
      );

      if (!resolutions || resolutions.length === 0) {
        throw ApiError.notFound('Resolution not found.');
      }

      const resolution = resolutions[0];

      // 3b. Lock complaint row
      const [complaints] = await connection.query(
        `SELECT id, complaint_code, student_id, department_id, status 
         FROM complaints 
         WHERE id = ? 
         FOR UPDATE`,
        [resolution.complaint_id]
      );

      if (!complaints || complaints.length === 0) {
        throw ApiError.notFound('Complaint not found.');
      }

      const complaint = complaints[0];

      // 3c. Ownership validation: Only complaint-owning student can verify
      if (complaint.student_id !== user.id) {
        // Must return 404 to prevent enumeration
        throw ApiError.notFound('Resolution not found.');
      }

      // 3d. Resolution status check: Must currently be 'submitted'
      if (resolution.status !== 'submitted') {
        throw ApiError.badRequest(
          `Resolution has already been ${resolution.status}. Only resolutions in 'submitted' status can be verified.`
        );
      }

      // 3e. Complaint status check: Must currently be 'awaiting_verification'
      if (complaint.status !== 'awaiting_verification') {
        throw ApiError.badRequest(
          `Cannot verify resolution for a complaint in '${complaint.status}' status. Complaint must be in 'awaiting_verification' status.`
        );
      }

      let newResolutionStatus;
      let newComplaintStatus;
      let verificationRemarks;
      let historyRemarks;

      if (decision === 'accepted') {
        verificationRemarks = remarks ? remarks.trim() : 'Resolution accepted by student';

        const [verifRows] = await connection.query(
          `SELECT id, verified_by, verifier_role, is_legacy, verification_status
           FROM resolution_verifications
           WHERE resolution_id = ?`,
          [resolution.id]
        );

        const activeVerifs = (verifRows || []).filter((v) => !v.is_legacy);
        const alreadyConfirmedByStudent = activeVerifs.some(
          (v) =>
            v.verification_status === 'accepted' &&
            (isSameCanonicalRole(v.verifier_role, ['Student']) ||
              (!v.verifier_role && Number(v.verified_by) === Number(user.id)))
        );
        if (alreadyConfirmedByStudent) {
          throw ApiError.conflict('Student has already confirmed this resolution.');
        }

        const hasHodConfirmation = activeVerifs.some(
          (v) => v.verification_status === 'accepted' && isHodRole(v.verifier_role)
        );

        // 3f. Insert student resolution verification row (recording verifier_role when Migration 005+ schema is present)
        let verResult;
        try {
          [verResult] = await connection.query(
            `INSERT INTO resolution_verifications (
              resolution_id,
              verified_by,
              verifier_role,
              is_legacy,
              verification_status,
              remarks,
              verified_at
            ) VALUES (?, ?, 'Student', FALSE, 'accepted', ?, CURRENT_TIMESTAMP)`,
            [resolution.id, user.id, verificationRemarks]
          );
        } catch (insertErr) {
          if (insertErr?.code === 'ER_BAD_FIELD_ERROR' || insertErr?.errno === 1054) {
            [verResult] = await connection.query(
              `INSERT INTO resolution_verifications (
                resolution_id,
                verified_by,
                verification_status,
                remarks,
                verified_at
              ) VALUES (?, ?, 'accepted', ?, CURRENT_TIMESTAMP)`,
              [resolution.id, user.id, verificationRemarks]
            );
          } else {
            throw insertErr;
          }
        }

        if (hasHodConfirmation) {
          newResolutionStatus = 'accepted';
          newComplaintStatus = 'closed';
          historyRemarks = 'Complaint closed upon dual (HOD + Student) resolution acceptance';

          // 3g. Update resolution status to 'accepted'
          await connection.query(
            `UPDATE resolutions
             SET status = 'accepted'
             WHERE id = ?`,
            [resolution.id]
          );

          // Test-only failure injection point (active strictly in test environment)
          if (process.env.NODE_ENV === 'test') {
            const activeHook = options?._testFailureHook || testFailureHook;
            if (typeof activeHook === 'function') {
              await activeHook({
                stage: 'after_resolution_update',
                decision: 'accepted',
                resolutionId: resolution.id,
                complaintId: complaint.id,
                connection
              });
            }
          }

          // 3h. Update complaint status to 'closed' and record closed_at
          await connection.query(
            `UPDATE complaints
             SET status = 'closed', closed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [complaint.id]
          );

          // 3i. Insert complaint status history
          await connection.query(
            `INSERT INTO complaint_status_history (
              complaint_id,
              previous_status,
              new_status,
              changed_by,
              remarks,
              changed_at
            ) VALUES (?, 'awaiting_verification', 'closed', ?, ?, CURRENT_TIMESTAMP)`,
            [complaint.id, user.id, historyRemarks]
          );

          // 3j. Audit log: resolution_accepted
          await AuditService.logEvent(connection, {
            actorUserId: user.id,
            entityType: 'resolution',
            entityId: resolution.id,
            action: 'resolution_accepted',
            oldValues: { status: 'submitted' },
            newValues: { status: 'accepted', remarks: verificationRemarks },
            ipAddress
          });

          // 3k. Audit log: complaint_closed
          await AuditService.logEvent(connection, {
            actorUserId: user.id,
            entityType: 'complaint',
            entityId: complaint.id,
            action: 'complaint_closed',
            oldValues: { status: 'awaiting_verification' },
            newValues: { status: 'closed', closed_at: new Date().toISOString() },
            ipAddress
          });

          // Dispatch in-app notifications on closure
          if (resolution.submitted_by && resolution.submitted_by !== user.id) {
            await NotificationService.createNotification(
              {
                recipient_user_id: resolution.submitted_by,
                complaint_id: complaint.id,
                notification_type: 'resolution_accepted',
                title: 'Resolution Accepted — Complaint Closed',
                message: `Both the HOD and student have confirmed the resolution for complaint ${complaint.complaint_code}. The complaint is now closed.`
              },
              connection
            );
          }

          if (complaint.department_id) {
            const [deptRows] = await connection.query(
              'SELECT department_head_id FROM departments WHERE id = ?',
              [complaint.department_id]
            );
            const hodId = deptRows[0]?.department_head_id;
            if (hodId && hodId !== user.id && hodId !== resolution.submitted_by) {
              await NotificationService.createNotification(
                {
                  recipient_user_id: hodId,
                  complaint_id: complaint.id,
                  notification_type: 'resolution_accepted',
                  title: 'Complaint Closed Upon Dual Confirmation',
                  message: `Complaint ${complaint.complaint_code} has been closed following both HOD and student resolution acceptance.`
                },
                connection
              );
            }
          }

          await connection.commit();

          return {
            resolution_id: resolution.id,
            complaint_id: complaint.id,
            decision: 'accepted',
            resolution_status: 'accepted',
            complaint_status: 'closed',
            verification: {
              id: verResult.insertId,
              verification_status: 'accepted',
              remarks: verificationRemarks,
              verified_at: new Date().toISOString()
            }
          };
        }

        // Student-only confirmation: preserve 'submitted' / 'awaiting_verification' until HOD also confirms
        await AuditService.logEvent(connection, {
          actorUserId: user.id,
          entityType: 'resolution',
          entityId: resolution.id,
          action: 'resolution_accepted',
          oldValues: { status: 'submitted' },
          newValues: {
            status: 'submitted',
            student_confirmed: true,
            awaiting_role: 'Department Head',
            remarks: verificationRemarks
          },
          ipAddress
        });

        if (resolution.submitted_by && resolution.submitted_by !== user.id) {
          await NotificationService.createNotification(
            {
              recipient_user_id: resolution.submitted_by,
              complaint_id: complaint.id,
              notification_type: 'resolution_accepted',
              title: 'Student Confirmed Resolution (Awaiting HOD)',
              message: `The student has confirmed the resolution for complaint ${complaint.complaint_code}. Awaiting HOD confirmation to close.`
            },
            connection
          );
        }

        if (complaint.department_id) {
          const [deptRows] = await connection.query(
            'SELECT department_head_id FROM departments WHERE id = ?',
            [complaint.department_id]
          );
          const hodId = deptRows[0]?.department_head_id;
          if (hodId && hodId !== user.id && hodId !== resolution.submitted_by) {
            await NotificationService.createNotification(
              {
                recipient_user_id: hodId,
                complaint_id: complaint.id,
                notification_type: 'resolution_accepted',
                title: 'Student Confirmed Resolution — HOD Confirmation Required',
                message: `The student confirmed resolution for complaint ${complaint.complaint_code}. Your HOD confirmation is required before closure.`
              },
              connection
            );
          }
        }

        await connection.commit();

        return {
          resolution_id: resolution.id,
          complaint_id: complaint.id,
          decision: 'accepted',
          resolution_status: 'submitted',
          complaint_status: 'awaiting_verification',
          awaiting_role: 'Department Head',
          dual_confirmation_pending: true,
          verification: {
            id: verResult.insertId,
            verification_status: 'accepted',
            remarks: verificationRemarks,
            verified_at: new Date().toISOString()
          }
        };
      } else {
        // Dispute workflow
        newResolutionStatus = 'disputed';
        newComplaintStatus = 'reopened';
        verificationRemarks = remarks.trim();
        historyRemarks = `Resolution disputed by student: ${verificationRemarks}`;

        // 3f. Update resolution status to 'disputed'
        await connection.query(
          `UPDATE resolutions 
           SET status = 'disputed' 
           WHERE id = ?`,
          [resolution.id]
        );

        // Test-only failure injection point (active strictly in test environment)
        if (process.env.NODE_ENV === 'test') {
          const activeHook = options?._testFailureHook || testFailureHook;
          if (typeof activeHook === 'function') {
            await activeHook({
              stage: 'after_resolution_update',
              decision: 'disputed',
              resolutionId: resolution.id,
              complaintId: complaint.id,
              connection
            });
          }
        }

        // 3g. Insert resolution verification row
        const [verResult] = await connection.query(
          `INSERT INTO resolution_verifications (
            resolution_id,
            verified_by,
            verification_status,
            remarks,
            verified_at
          ) VALUES (?, ?, 'disputed', ?, CURRENT_TIMESTAMP)`,
          [resolution.id, user.id, verificationRemarks]
        );

        // 3h. Update complaint status to 'reopened'
        await connection.query(
          `UPDATE complaints 
           SET status = 'reopened', updated_at = CURRENT_TIMESTAMP 
           WHERE id = ?`,
          [complaint.id]
        );

        // 3i. Insert complaint status history
        await connection.query(
          `INSERT INTO complaint_status_history (
            complaint_id,
            previous_status,
            new_status,
            changed_by,
            remarks,
            changed_at
          ) VALUES (?, 'awaiting_verification', 'reopened', ?, ?, CURRENT_TIMESTAMP)`,
          [complaint.id, user.id, historyRemarks]
        );

        // 3j. Audit log: resolution_disputed
        await AuditService.logEvent(connection, {
          actorUserId: user.id,
          entityType: 'resolution',
          entityId: resolution.id,
          action: 'resolution_disputed',
          oldValues: { status: 'submitted' },
          newValues: { status: 'disputed', remarks: verificationRemarks },
          ipAddress
        });

        // Dispatch in-app notifications on dispute
        if (resolution.submitted_by && resolution.submitted_by !== user.id) {
          await NotificationService.createNotification(
            {
              recipient_user_id: resolution.submitted_by,
              complaint_id: complaint.id,
              notification_type: 'resolution_disputed',
              title: 'Resolution Disputed by Student',
              message: `The student disputed the resolution for complaint ${complaint.complaint_code}. Remarks: "${verificationRemarks}". The complaint has been reopened.`
            },
            connection
          );
        }

        if (complaint.department_id) {
          const [deptRows] = await connection.query(
            'SELECT department_head_id FROM departments WHERE id = ?',
            [complaint.department_id]
          );
          const hodId = deptRows[0]?.department_head_id;
          if (hodId && hodId !== user.id && hodId !== resolution.submitted_by) {
            await NotificationService.createNotification(
              {
                recipient_user_id: hodId,
                complaint_id: complaint.id,
                notification_type: 'resolution_disputed',
                title: 'Resolution Disputed — Complaint Reopened',
                message: `Resolution for complaint ${complaint.complaint_code} was disputed by student. Remarks: "${verificationRemarks}".`
              },
              connection
            );
          }
        }

        await connection.commit();

        return {
          resolution_id: resolution.id,
          complaint_id: complaint.id,
          decision: 'disputed',
          resolution_status: 'disputed',
          complaint_status: 'reopened',
          verification: {
            id: verResult.insertId,
            verification_status: 'disputed',
            remarks: verificationRemarks,
            verified_at: new Date().toISOString()
          }
        };
      }
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  /**
   * Registers a test-only failure injection hook for transaction rollback audits.
   * Strictly disallowed and inactive outside the test environment (process.env.NODE_ENV === 'test').
   */
  static setTestFailureHook(hookFn) {
    if (process.env.NODE_ENV !== 'test') {
      throw new Error('Test failure hook cannot be set outside test environment');
    }
    testFailureHook = hookFn;
  }

  static clearTestFailureHook() {
    testFailureHook = null;
  }

  static get _testFailureHook() {
    return process.env.NODE_ENV === 'test' ? testFailureHook : null;
  }
}
