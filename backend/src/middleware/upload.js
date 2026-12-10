import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { ApiError } from '../utils/errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Configurable base upload storage directory (outside public static directories, compatible with persistent disks)
export const UPLOAD_STORAGE_DIR = process.env.UPLOAD_STORAGE_DIR
  ? path.resolve(process.env.UPLOAD_STORAGE_DIR)
  : path.resolve(__dirname, '../../uploads');

// Base directory for resolution evidence files (supports isolated test override)
export const RESOLUTION_UPLOAD_DIR = process.env.RESOLUTION_UPLOAD_DIR
  ? path.resolve(process.env.RESOLUTION_UPLOAD_DIR)
  : path.join(UPLOAD_STORAGE_DIR, 'resolutions');

// Base directory for student complaint evidence files (supports isolated test override)
export const COMPLAINT_UPLOAD_DIR = process.env.COMPLAINT_UPLOAD_DIR
  ? path.resolve(process.env.COMPLAINT_UPLOAD_DIR)
  : path.join(UPLOAD_STORAGE_DIR, 'complaints');

for (const dir of [RESOLUTION_UPLOAD_DIR, COMPLAINT_UPLOAD_DIR]) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function parsePositiveIntEnv(name, fallback) {
  const raw = Number(process.env[name]);
  return Number.isInteger(raw) && raw > 0 ? raw : fallback;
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

export const MAX_FILE_SIZE = parsePositiveIntEnv('MAX_EVIDENCE_FILE_SIZE_BYTES', 10 * 1024 * 1024); // 10 MB default
export const MAX_FILE_COUNT = parsePositiveIntEnv('MAX_EVIDENCE_FILES', 5); // 5 files default
export const MAX_TOTAL_UPLOAD_SIZE = parsePositiveIntEnv('MAX_EVIDENCE_TOTAL_SIZE_BYTES', 25 * 1024 * 1024); // 25 MB default

export const UPLOAD_LIMITS = {
  fileSize: MAX_FILE_SIZE,
  files: MAX_FILE_COUNT,
  fields: 12,
  parts: MAX_FILE_COUNT + 12,
  fieldSize: 64 * 1024,
  fieldNameSize: 100
};

const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.sh', '.bat', '.cmd', '.js', '.mjs', '.cjs', '.php', '.py',
  '.pl', '.jsp', '.html', '.htm', '.svg', '.jar', '.com', '.vbs', '.ps1', '.dll', '.msi'
]);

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

function isWithinAllowedUploadDir(resolvedPath) {
  return [RESOLUTION_UPLOAD_DIR, COMPLAINT_UPLOAD_DIR].some((baseDir) => {
    const withSep = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
    return resolvedPath.startsWith(withSep);
  });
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
        const resolvedPath = path.resolve(targetPath);
        if (isWithinAllowedUploadDir(resolvedPath) && fs.existsSync(resolvedPath)) {
          await fs.promises.unlink(resolvedPath);
        }
      } catch {
        // Silently ignore unlink errors during rollback
      }
    }
  }
}

/**
 * Validates uploaded files' sizes, filenames, extensions, and magic-byte signatures,
 * then renames each file to a server-generated UUID + canonical extension inside targetDir.
 * Cleans up all files if any validation step fails.
 */
export async function validateAndFinalizeUploadedFiles(
  files = [],
  { targetDir = COMPLAINT_UPLOAD_DIR, relativePrefix = 'uploads/complaints' } = {}
) {
  if (!Array.isArray(files) || files.length === 0) return [];

  if (files.length > MAX_FILE_COUNT) {
    await removeUploadedFiles(files);
    throw ApiError.badRequest(`Maximum ${MAX_FILE_COUNT} evidence files are permitted per submission.`);
  }

  let totalBytes = 0;
  for (const f of files) {
    totalBytes += Number(f.size || 0);
  }
  if (totalBytes > MAX_TOTAL_UPLOAD_SIZE) {
    await removeUploadedFiles(files);
    throw ApiError.badRequest(
      `Total upload size exceeds the maximum allowed limit of ${Math.round(MAX_TOTAL_UPLOAD_SIZE / (1024 * 1024))} MB.`
    );
  }

  const verifiedFiles = [];
  const dirWithSep = targetDir.endsWith(path.sep) ? targetDir : `${targetDir}${path.sep}`;

  try {
    for (const file of files) {
      if (!file.path || typeof file.path !== 'string') {
        throw ApiError.badRequest('Missing uploaded file data.');
      }
      if (file.size <= 0) {
        throw ApiError.badRequest(`File '${file.originalname}' is empty.`);
      }
      if (file.size > MAX_FILE_SIZE) {
        throw ApiError.badRequest(
          `File '${file.originalname}' exceeds the maximum allowed size of ${Math.round(MAX_FILE_SIZE / (1024 * 1024))} MB.`
        );
      }
      if (/[\x00-\x1f\x7f]/.test(file.originalname || '')) {
        throw ApiError.badRequest('Original filename contains invalid control characters.');
      }
      if (String(file.originalname || '').length > 255) {
        throw ApiError.badRequest('Original filename exceeds maximum allowed length of 255 characters.');
      }

      const pathSegments = String(file.originalname || '').split(/[\\/]/).filter(Boolean);
      const rawBasename = pathSegments.length > 0 ? pathSegments[pathSegments.length - 1] : 'unnamed_file';
      const sanitizedOriginalName = rawBasename.replace(/[\/\\]/g, '_').trim() || 'unnamed_file';
      const suppliedExt = path.extname(sanitizedOriginalName).toLowerCase();

      if (DANGEROUS_EXTENSIONS.has(suppliedExt)) {
        throw ApiError.badRequest(`Rejected dangerous file extension: ${suppliedExt}`);
      }

      const verifiedMime = await detectVerifiedMimeType(file.path);
      const allowedExtensionsForMime = ALLOWED_EVIDENCE_TYPES[verifiedMime] || [];
      if (!suppliedExt || !allowedExtensionsForMime.includes(suppliedExt)) {
        throw ApiError.badRequest(
          `File extension '${suppliedExt}' does not match detected file signature '${verifiedMime}'.`
        );
      }
      if (file.mimetype && file.mimetype !== verifiedMime && !(verifiedMime === 'image/jpeg' && file.mimetype === 'image/jpg')) {
        throw ApiError.badRequest(
          `Declared MIME type '${file.mimetype}' does not match detected file signature '${verifiedMime}'.`
        );
      }

      const canonicalExt = MIME_TO_CANONICAL_EXT[verifiedMime] || '.bin';
      const rawStoredBasename = path.basename(file.filename || '', path.extname(file.filename || '')) || crypto.randomUUID();
      const baseStoredName = rawStoredBasename.replace(/\.upload$/, '');
      const storedFilename = `${baseStoredName}${canonicalExt}`;
      const finalDiskPath = path.resolve(targetDir, storedFilename);

      if (!finalDiskPath.startsWith(dirWithSep)) {
        throw ApiError.badRequest('Invalid target storage path.');
      }

      if (path.resolve(file.path) !== finalDiskPath) {
        await fs.promises.rename(file.path, finalDiskPath);
        file.path = finalDiskPath;
        file.filename = storedFilename;
      }

      verifiedFiles.push({
        original_filename: sanitizedOriginalName,
        stored_filename: storedFilename,
        mime_type: verifiedMime,
        file_size: file.size,
        storage_path: `${relativePrefix}/${storedFilename}`,
        path: finalDiskPath
      });
    }

    return verifiedFiles;
  } catch (err) {
    await removeUploadedFiles([...files, ...verifiedFiles]);
    throw err;
  }
}

function createDiskStorage(targetDir) {
  return multer.diskStorage({
    destination: (req, file, cb) => {
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      cb(null, targetDir);
    },
    filename: (req, file, cb) => {
      const storedName = `${crypto.randomUUID()}.upload`;
      cb(null, storedName);
    }
  });
}

function evidenceFileFilter(req, file, cb) {
  if (/[\x00-\x1f\x7f]/.test(file.originalname)) {
    return cb(new ApiError(400, 'Original filename contains invalid control characters.'));
  }
  if (file.originalname.length > 255) {
    return cb(new ApiError(400, 'Original filename exceeds maximum allowed length of 255 characters.'));
  }

  const ext = path.extname(file.originalname).toLowerCase();
  if (DANGEROUS_EXTENSIONS.has(ext)) {
    return cb(new ApiError(400, `Rejected dangerous file extension: ${ext}`));
  }

  const isAllowedExt = Object.values(ALLOWED_EVIDENCE_TYPES).flat().includes(ext);
  const isAllowedMime = Object.keys(ALLOWED_EVIDENCE_TYPES).includes(file.mimetype);

  if (!isAllowedExt || !isAllowedMime) {
    return cb(
      new ApiError(
        400,
        `Unsupported file type '${file.mimetype}'. Allowed types: JPEG, PNG, WebP, PDF.`
      )
    );
  }

  cb(null, true);
}

export const resolutionUpload = multer({
  storage: createDiskStorage(RESOLUTION_UPLOAD_DIR),
  limits: UPLOAD_LIMITS,
  fileFilter: evidenceFileFilter
});

export const complaintUpload = multer({
  storage: createDiskStorage(COMPLAINT_UPLOAD_DIR),
  limits: UPLOAD_LIMITS,
  fileFilter: evidenceFileFilter
});

function wrapUploadMiddleware(multerInstance, fieldName) {
  return (req, res, next) => {
    const upload = multerInstance.array(fieldName, UPLOAD_LIMITS.files);
    upload(req, res, async (err) => {
      if (err) {
        const filesToClean = [];
        if (req.file) filesToClean.push(req.file);
        if (Array.isArray(req.files) && req.files.length > 0) filesToClean.push(...req.files);
        if (filesToClean.length > 0) {
          await removeUploadedFiles(filesToClean);
        }
        return next(err);
      }

      // Enforce total request upload size across all files
      const totalBytes = (req.files || []).reduce((acc, f) => acc + Number(f.size || 0), 0);
      if (totalBytes > MAX_TOTAL_UPLOAD_SIZE) {
        await removeUploadedFiles(req.files || []);
        return next(
          new ApiError(
            400,
            `Total upload size exceeds the maximum allowed limit of ${Math.round(MAX_TOTAL_UPLOAD_SIZE / (1024 * 1024))} MB.`
          )
        );
      }

      next();
    });
  };
}

export const handleResolutionUpload = wrapUploadMiddleware(resolutionUpload, 'evidence');
export const handleComplaintUpload = wrapUploadMiddleware(complaintUpload, 'evidence');
