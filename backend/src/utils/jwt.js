import jwt from 'jsonwebtoken';
import dotenv from 'dotenv';

dotenv.config();

const MIN_SECRET_LENGTH = 32;

/**
 * Validates and retrieves the JWT secret from environment variables.
 * Never uses a hardcoded fallback secret.
 * @returns {string} The validated secret key.
 */
export function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof secret !== 'string') {
    throw new Error('[Security Error] JWT_SECRET environment variable is missing.');
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`[Security Error] JWT_SECRET must be at least ${MIN_SECRET_LENGTH} characters long.`);
  }
  return secret;
}

/**
 * Retrieves the token expiration duration from environment variables.
 * @returns {string} Duration (e.g. '1d', '24h').
 */
export function getJwtExpiresIn() {
  return process.env.JWT_EXPIRES_IN || '1d';
}

/**
 * Generates a signed JWT for an authenticated user.
 * Payload includes only minimal identity information.
 * @param {object} payload - Identity data (e.g. { userId, roleName }).
 * @param {object} [options] - Optional JWT sign options.
 * @returns {string} Signed JWT.
 */
export function signToken(payload, options = {}) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Payload must be a valid object.');
  }
  const secret = getJwtSecret();
  const expiresIn = options.expiresIn || getJwtExpiresIn();

  return jwt.sign(payload, secret, {
    expiresIn,
    algorithm: 'HS256',
    ...options
  });
}

/**
 * Verifies a JWT token signature and expiration.
 * @param {string} token - Bearer JWT token string.
 * @returns {object} Decoded token payload.
 */
export function verifyToken(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('Token must be a non-empty string.');
  }
  const secret = getJwtSecret();
  return jwt.verify(token, secret, { algorithms: ['HS256'] });
}
