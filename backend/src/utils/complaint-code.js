import crypto from 'crypto';

/**
 * Generates a human-readable complaint reference code.
 * Example format: CMP-2026-7K8P9
 * Uses unambiguous characters (excluding 0, O, 1, I).
 *
 * @returns {string} Formatted reference code.
 */
export function generateComplaintCode() {
  const year = new Date().getFullYear();
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const randomBytes = crypto.randomBytes(5);
  let suffix = '';
  for (let i = 0; i < 5; i++) {
    suffix += alphabet[randomBytes[i] % alphabet.length];
  }
  return `CMP-${year}-${suffix}`;
}
