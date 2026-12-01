import { ZodError } from 'zod';
import { ApiError } from '../utils/errors.js';

/**
 * Centralized Express error-handling middleware.
 * Guarantees no sensitive internals, SQL queries, or stack traces leak to the client.
 */
export function errorHandler(err, req, res, next) {
  // 1. Zod input validation errors
  if (err instanceof ZodError) {
    const issues = err.issues || err.errors || [];
    const formattedErrors = issues.map((e) => ({
      field: e.path.join('.'),
      message: e.message
    }));

    return res.status(400).json({
      success: false,
      message: 'Validation failed.',
      errors: formattedErrors
    });
  }

  // 1b. Multer file upload errors
  if (err.name === 'MulterError') {
    let message = err.message || 'File upload error.';
    if (err.code === 'LIMIT_FILE_SIZE') {
      message = 'File size exceeds maximum permitted limit of 10 MB.';
    } else if (err.code === 'LIMIT_FILE_COUNT') {
      message = 'Exceeded maximum permitted file count (maximum 5 files).';
    } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
      message = `Unexpected upload field '${err.field}'. Only 'evidence' files are allowed.`;
    } else if (err.code === 'LIMIT_FIELD_COUNT') {
      message = 'Exceeded maximum permitted field count (maximum 10 fields).';
    } else if (err.code === 'LIMIT_FIELD_VALUE') {
      message = 'Field size exceeds maximum permitted limit of 64 KB.';
    } else if (err.code === 'LIMIT_PART_COUNT') {
      message = 'Exceeded maximum permitted parts count.';
    }
    return res.status(400).json({
      success: false,
      message
    });
  }

  // 1c. Malformed multipart request stream errors
  if (
    err.message &&
    (err.message.includes('Multipart') ||
      err.message.includes('boundary') ||
      err.message.includes('Unexpected end of form') ||
      err.message.includes('malformed'))
  ) {
    return res.status(400).json({
      success: false,
      message: 'Malformed multipart form data request.'
    });
  }

  // 2. Custom application errors (ApiError)
  if (err instanceof ApiError) {
    const response = {
      success: false,
      message: err.message
    };
    if (err.errors) {
      response.errors = err.errors;
    }
    return res.status(err.status).json(response);
  }

  // 3. Syntax / JSON parse errors
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      success: false,
      message: 'Malformed JSON payload in request body.'
    });
  }

  // 3b. Payload too large errors (express.json limit exceeded)
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({
      success: false,
      message: 'Request payload exceeds maximum permitted size limit.'
    });
  }

  // 4. Log unexpected internal errors server-side only
  console.error('[Internal Error Handler]', {
    method: req.method,
    url: req.originalUrl,
    errorName: err.name,
    errorMessage: err.message
  });

  // 5. Generic safe response for unhandled errors
  return res.status(500).json({
    success: false,
    message: 'An unexpected internal server error occurred. Please try again later.'
  });
}
