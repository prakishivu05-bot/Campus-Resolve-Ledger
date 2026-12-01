import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { signToken, verifyToken, getJwtSecret } from '../src/utils/jwt.js';

describe('JWT Utility Tests', () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalExpiresIn = process.env.JWT_EXPIRES_IN;

  beforeEach(() => {
    process.env.JWT_SECRET = 'this_is_a_very_secure_test_jwt_secret_key_32chars!';
    process.env.JWT_EXPIRES_IN = '1h';
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
    process.env.JWT_EXPIRES_IN = originalExpiresIn;
  });

  test('successfully signs and verifies a valid JWT payload', () => {
    const payload = { userId: 42, roleName: 'Student' };
    const token = signToken(payload);

    assert.ok(typeof token === 'string' && token.length > 20, 'Token must be a valid JWT string');

    const decoded = verifyToken(token);
    assert.equal(decoded.userId, 42);
    assert.equal(decoded.roleName, 'Student');
    assert.ok(decoded.exp, 'Decoded token must have expiration timestamp');
  });

  test('rejects an expired JWT', async () => {
    // Generate token with 1 millisecond expiration
    const token = signToken({ userId: 10, roleName: 'Staff' }, { expiresIn: '1ms' });

    // Wait 20ms to ensure expiration
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.throws(
      () => verifyToken(token),
      (err) => err.name === 'TokenExpiredError',
      'Should throw TokenExpiredError for expired token'
    );
  });

  test('rejects a tampered or invalid token', () => {
    const validToken = signToken({ userId: 1, roleName: 'Student' });
    const tamperedToken = validToken.slice(0, -6) + 'abc123';

    assert.throws(
      () => verifyToken(tamperedToken),
      /invalid signature|jwt malformed/,
      'Should reject tampered token'
    );

    assert.throws(
      () => verifyToken('not-a-token'),
      /jwt malformed/,
      'Should reject malformed token string'
    );
  });

  test('fails safely if JWT_SECRET is missing', () => {
    delete process.env.JWT_SECRET;

    assert.throws(
      () => getJwtSecret(),
      /JWT_SECRET environment variable is missing/,
      'Should fail when JWT_SECRET is unset'
    );
  });

  test('fails safely if JWT_SECRET is too short (< 32 characters)', () => {
    process.env.JWT_SECRET = 'short_secret';

    assert.throws(
      () => getJwtSecret(),
      /must be at least 32 characters long/,
      'Should fail when JWT_SECRET is under 32 characters'
    );
  });
});
