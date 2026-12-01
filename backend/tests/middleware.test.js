import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createAuthenticateMiddleware } from '../src/middleware/authenticate.js';
import { authorizeRoles } from '../src/middleware/authorize.js';
import { signToken } from '../src/utils/jwt.js';

describe('Middleware Hardening & Role Verification Tests', () => {
  const originalSecret = process.env.JWT_SECRET;

  beforeEach(() => {
    process.env.JWT_SECRET = 'secure_test_key_for_middleware_tests_32chars!';
  });

  afterEach(() => {
    process.env.JWT_SECRET = originalSecret;
  });

  describe('authenticate middleware edge cases', () => {
    test('rejects missing Authorization header with 401', async () => {
      const authMiddleware = createAuthenticateMiddleware({});
      const req = { headers: {} };
      let capturedError;
      await authMiddleware(req, {}, (err) => {
        capturedError = err;
      });
      assert.equal(capturedError.status, 401);
    });

    test('rejects malformed Bearer scheme with 401', async () => {
      const authMiddleware = createAuthenticateMiddleware({});
      const req = { headers: { authorization: 'BearerTokenWithoutSpace' } };
      let capturedError;
      await authMiddleware(req, {}, (err) => {
        capturedError = err;
      });
      assert.equal(capturedError.status, 401);
    });

    test('rejects empty token string with 401', async () => {
      const authMiddleware = createAuthenticateMiddleware({});
      const req = { headers: { authorization: 'Bearer ' } };
      let capturedError;
      await authMiddleware(req, {}, (err) => {
        capturedError = err;
      });
      assert.equal(capturedError.status, 401);
    });

    test('rejects deleted / missing user in database with 401', async () => {
      const token = signToken({ userId: 999, roleName: 'Student' });
      const mockPool = { query: async () => [[]] };

      const authMiddleware = createAuthenticateMiddleware(mockPool);
      const req = { headers: { authorization: `Bearer ${token}` } };
      let capturedError;
      await authMiddleware(req, {}, (err) => {
        capturedError = err;
      });

      assert.equal(capturedError.status, 401);
      assert.match(capturedError.message, /User account does not exist/);
    });

    test('role change in database immediately takes effect and overrides token role', async () => {
      // Token was issued when user had 'Staff' role
      const token = signToken({ userId: 5, roleName: 'Staff' });

      // In database, the user has been promoted to 'Administrator'
      const mockPool = {
        query: async () => [
          [
            {
              id: 5,
              full_name: 'Admin User',
              email: 'admin@campus.edu',
              is_active: 1,
              role: 'Administrator'
            }
          ]
        ]
      };

      const authMiddleware = createAuthenticateMiddleware(mockPool);
      const req = { headers: { authorization: `Bearer ${token}` } };
      let nextCalled = false;
      await authMiddleware(req, {}, () => {
        nextCalled = true;
      });

      assert.equal(nextCalled, true);
      assert.equal(req.user.role, 'Administrator', 'Live database role must override token role');
      assert.equal(req.user.password_hash, undefined, 'Must not expose password_hash in req.user');
    });
  });

  describe('authorizeRoles middleware behavior', () => {
    test('authorizes allowed roles and blocks forbidden roles', () => {
      const adminOnly = authorizeRoles('Administrator');

      // Test authorized user
      const reqAllowed = { user: { id: 1, role: 'Administrator' } };
      let allowed = false;
      adminOnly(reqAllowed, {}, () => {
        allowed = true;
      });
      assert.equal(allowed, true);

      // Test unauthorized user
      const reqBlocked = { user: { id: 2, role: 'Staff' } };
      let capturedError;
      adminOnly(reqBlocked, {}, (err) => {
        capturedError = err;
      });
      assert.equal(capturedError.status, 403);
    });
  });
});
