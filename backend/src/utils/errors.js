/**
 * Custom application error carrying HTTP status codes and structured details.
 */
export class ApiError extends Error {
  constructor(status, message, errors = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }

  static badRequest(message, errors = null) {
    return new ApiError(400, message, errors);
  }

  static unauthorized(message = 'Unauthorized', errors = null) {
    return new ApiError(401, message, errors);
  }

  static forbidden(message = 'Forbidden', errors = null) {
    return new ApiError(403, message, errors);
  }

  static notFound(message = 'Resource not found', errors = null) {
    return new ApiError(404, message, errors);
  }

  static conflict(message, errors = null) {
    return new ApiError(409, message, errors);
  }

  static internal(message = 'Internal server error', errors = null) {
    return new ApiError(500, message, errors);
  }
}
