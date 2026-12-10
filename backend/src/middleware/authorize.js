import { ApiError } from '../utils/errors.js';
import { isSameCanonicalRole } from '../utils/roles.js';

/**
 * Role-based authorization middleware.
 * Verifies that the authenticated user possesses one of the allowed canonical roles
 * (preserving alias compatibility for Staff/Faculty, Department Head/HOD, Administrator/System Admin,
 * while keeping Faculty Admin and Management strictly separated).
 * @param {...string} allowedRoles
 * @returns {Function} Express middleware.
 */
export function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new ApiError(401, 'Authentication required before checking permissions.'));
    }

    if (!req.user.role || !isSameCanonicalRole(req.user.role, allowedRoles)) {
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
