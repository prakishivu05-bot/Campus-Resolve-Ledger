import bcrypt from 'bcryptjs';

export const BCRYPT_SALT_ROUNDS = 12;
export const BCRYPT_MAX_BYTES = 72;

/**
 * Hashes a plaintext password using bcrypt with work factor >= 12.
 * Safely guards against bcrypt's 72-byte truncation boundary.
 * @param {string} password - Plaintext password.
 * @returns {Promise<string>} Password hash.
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('Password must be a non-empty string.');
  }
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES) {
    throw new Error(`Password exceeds bcrypt maximum length of ${BCRYPT_MAX_BYTES} bytes.`);
  }
  return bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
}

/**
 * Safely compares a plaintext password against a stored bcrypt hash.
 * Handles invalid, malformed, or null hashes safely without throwing unhandled errors.
 * @param {string} password - Plaintext password.
 * @param {string} hash - Stored bcrypt hash.
 * @returns {Promise<boolean>} True if match, false otherwise.
 */
export async function comparePassword(password, hash) {
  if (typeof password !== 'string' || typeof hash !== 'string' || !password || !hash) {
    return false;
  }
  if (Buffer.byteLength(password, 'utf8') > BCRYPT_MAX_BYTES) {
    return false;
  }
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}
