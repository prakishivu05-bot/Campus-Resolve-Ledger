import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { ApiError } from '../utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Base directory for resolution evidence files (supports isolated test override)
export const RESOLUTION_UPLOAD_DIR = process.env.RESOLUTION_UPLOAD_DIR
  ? path.resolve(process.env.RESOLUTION_UPLOAD_DIR)
  : path.resolve(__dirname, '../../uploads/resolutions');

// Ensure directory exists synchronously on startup
if (!fs.existsSync(RESOLUTION_UPLOAD_DIR)) {
  fs.mkdirSync(RESOLUTION_UPLOAD_DIR, { recursive: true });
}

// Allowed MIME types and extensions
export const ALLOWED_EVIDENCE_TYPES = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
  'application/pdf': ['.pdf']
};

export const MIME_TO_CANONICAL_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf'
};

export const UPLOAD_LIMITS = {
  fileSize: 10 * 1024 * 1024, // 10 MB per file
  files: 5,                   // Maximum 5 files
  fields: 10,                 // Maximum 10 text fields
  parts: 15,                  // Maximum 15 parts (files + text fields)
  fieldSize: 64 * 1024,       // 64 KB per text field
  fieldNameSize: 100          // Field name max 100 bytes
};

export const MAX_FILE_SIZE = UPLOAD_LIMITS.fileSize;
export const MAX_FILE_COUNT = UPLOAD_LIMITS.files;

/**
 * Validates magic number / file signature by inspecting initial file bytes.
 * Never trusts client Content-Type headers or file extensions alone.
 *
 * @param {string} filePath - Absolute path to uploaded file on disk.
 * @returns {Promise<string>} Detected verified MIME type.
 */
export async function detectVerifiedMimeType(filePath) {
  const buffer = Buffer.alloc(16);
  let fileHandle;

  try {
    fileHandle = await fs.promises.open(filePath, 'r');
    const { bytesRead } = await fileHandle.read(buffer, 0, 16, 0);

    if (bytesRead < 4) {
      throw new ApiError(400, 'Uploaded file is corrupted or too small to verify.');
    }

    // 1. JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'image/jpeg';
    }

    // 2. PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
    ) {
      return 'image/png';
    }

    // 3. WebP: RIFF (bytes 0..3) ... WEBP (bytes 8..11)
    if (
      bytesRead >= 12 &&
      buffer.toString('utf8', 0, 4) === 'RIFF' &&
      buffer.toString('utf8', 8, 12) === 'WEBP'
    ) {
      return 'image/webp';
    }

    // 4. PDF: %PDF (25 50 44 46)
    if (buffer.toString('utf8', 0, 4) === '%PDF') {
      return 'application/pdf';
    }

    throw new ApiError(
      400,
      'Invalid file content. File signature does not match allowed evidence types (JPEG, PNG, WebP, PDF).'
    );
  } finally {
    if (fileHandle) {
      await fileHandle.close();
    }
  }
}

/**
 * Safely removes a list of uploaded files from disk.
 * Used during transaction rollback or validation rejection.
 *
 * @param {Array<object>} files - Array of multer file objects or objects containing `path`.
 */
export async function removeUploadedFiles(files = []) {
  if (!Array.isArray(files) || files.length === 0) return;

  for (const file of files) {
    const targetPath = file.path || file.storage_path;
    if (targetPath && typeof targetPath === 'string') {
      try {
        // Guarantee file is within RESOLUTION_UPLOAD_DIR to prevent path traversal cleanup
        const resolvedPath = path.resolve(targetPath);
        if (resolvedPath.startsWith(RESOLUTION_UPLOAD_DIR) && fs.existsSync(resolvedPath)) {
          await fs.promises.unlink(resolvedPath);
        }
      } catch {
        // Silently ignore unlink errors during rollback
      }
    }
  }
}

// Multer disk storage configuration
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, RESOLUTION_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    // Generate secure random UUID filename; never use original filename or untrusted extension
    const storedName = `${crypto.randomUUID()}.upload`;
    cb(null, storedName);
  }
});

// Multer upload instance with strict limits and hardened filter
export const resolutionUpload = multer({
  storage,
  limits: UPLOAD_LIMITS,
  fileFilter: (req, file, cb) => {
    // Reject control characters immediately
    if (/[\x00-\x1f\x7f]/.test(file.originalname)) {
      return cb(new ApiError(400, 'Original filename contains invalid control characters.'));
    }

    // Reject excessively long original filenames (> 255 chars)
    if (file.originalname.length > 255) {
      return cb(new ApiError(400, 'Original filename exceeds maximum allowed length of 255 characters.'));
    }

    // Initial extension and declared MIME check
    const ext = path.extname(file.originalname).toLowerCase();

    // Reject executable and script extensions immediately
    const dangerousExtensions = [
      '.exe', '.sh', '.bat', '.cmd', '.js', '.mjs', '.php', '.py',
      '.pl', '.jsp', '.html', '.svg', '.jar', '.com', '.vbs', '.ps1'
    ];
    if (dangerousExtensions.includes(ext)) {
      return cb(new ApiError(400, `Rejected dangerous file extension: ${ext}`));
    }

    const isAllowedExt = Object.values(ALLOWED_EVIDENCE_TYPES).flat().includes(ext);
    const isAllowedMime = Object.keys(ALLOWED_EVIDENCE_TYPES).includes(file.mimetype);

    if (!isAllowedExt && !isAllowedMime) {
      return cb(
        new ApiError(
          400,
          `Unsupported file type '${file.mimetype}'. Allowed types: JPEG, PNG, WebP, PDF.`
        )
      );
    }

    cb(null, true);
  }
});

/**
 * Restrictive multipart middleware for resolution submission.
 * Strictly accepts only the 'evidence' field with a maximum of 5 files.
 * Automatically purges any partially uploaded files if parsing or validation fails.
 */
export function handleResolutionUpload(req, res, next) {
  const upload = resolutionUpload.array('evidence', UPLOAD_LIMITS.files);

  upload(req, res, async (err) => {
    if (err) {
      // Purge any partial files uploaded during this failed request
      const filesToClean = [];
      if (req.file) {
        filesToClean.push(req.file);
      }
      if (Array.isArray(req.files) && req.files.length > 0) {
        filesToClean.push(...req.files);
      }
      if (filesToClean.length > 0) {
        await removeUploadedFiles(filesToClean);
      }

      return next(err);
    }
    next();
  });
}
