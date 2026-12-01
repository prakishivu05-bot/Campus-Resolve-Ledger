import { ApiError } from '../utils/errors.js';

/**
 * Role-based authorization middleware.
 * Verifies that the authenticated user possesses one of the allowed canonical roles.
 * @param {...string} allowedRoles - e.g. 'Administrator', 'Staff', 'Department Head'
 * @returns {Function} Express middleware.
 */
export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required before checking permissions.'));
    }

    if (!req.user.role || !allowedRoles.includes(req.user.role)) {
      return next(
        new ApiError(
          403,
          `Access denied. Requires one of the following roles: [${allowedRoles.join(', ')}].`
        )
      );
    }

    next();
  };
}
