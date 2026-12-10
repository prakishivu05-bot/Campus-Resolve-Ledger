import pool from '../config/database.js';
import { verifyToken } from '../utils/jwt.js';
import { ApiError } from '../utils/errors.js';

/**
 * Authentication middleware.
 * Verifies Bearer JWT and loads live user and role from database.
 * Does not trust outdated role claims in the JWT token alone.
 */
export function createAuthenticateMiddleware(dbPool = pool) {
  return async (req, res, next) => {
    try {
      const authHeader = req.headers.authorization;

      if (!authHeader || typeof authHeader !== 'string') {
        throw new ApiError(401, 'Authentication required. Authorization header is missing.');
      }

      const parts = authHeader.trim().split(' ');
      if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer' || !parts[1]) {
        throw new ApiError(401, 'Authentication required. Invalid Bearer token format.');
      }

      const token = parts[1];

      // Verify JWT signature & expiration
      let decoded;
      try {
        decoded = verifyToken(token);
      } catch (jwtError) {
        if (jwtError.name === 'TokenExpiredError') {
          throw new ApiError(401, 'Authentication session has expired. Please sign in again.');
        }
        throw new ApiError(401, 'Invalid authentication token.');
      }

      if (!decoded || !decoded.userId) {
        throw new ApiError(401, 'Invalid token payload: missing user identifier.');
      }

      // Query live user status and role from database to ensure up-to-date permissions
      const [users] = await dbPool.query(
        `SELECT 
            u.id, 
            u.full_name, 
            u.email, 
            u.is_active, 
            u.approval_status,
            u.student_identifier, 
            u.department_id, 
            r.role_name AS role,
            d.department_name
         FROM users u
         JOIN roles r ON u.role_id = r.id
         LEFT JOIN departments d ON u.department_id = d.id
         WHERE u.id = ?
         LIMIT 1`,
        [decoded.userId]
      );

      if (!users || users.length === 0) {
        throw new ApiError(401, 'Authentication failed. User account does not exist.');
      }

      const user = users[0];

      // Check privileged account approval status (if column present)
      if (user.approval_status === 'pending') {
        throw new ApiError(403, 'Your privileged account is pending System Admin approval.');
      }
      if (user.approval_status === 'rejected') {
        throw new ApiError(403, 'Your privileged account request was rejected by System Admin.');
      }

      // Check account activation
      if (!user.is_active) {
        throw new ApiError(401, 'Authentication failed. Account has been deactivated.');
      }

      // Attach safe user object to request (excluding password_hash)
      req.user = {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        student_identifier: user.student_identifier,
        department_id: user.department_id,
        department_name: user.department_name,
        role: user.role,
        approval_status: user.approval_status || 'approved'
      };

      next();
    } catch (error) {
      next(error);
    }
  };
}

export const authenticate = createAuthenticateMiddleware();
