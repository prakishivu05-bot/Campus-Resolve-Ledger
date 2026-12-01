import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { registerSchema, loginSchema } from '../src/utils/validation.js';

describe('Zod Input Validation & Hardening Tests', () => {
  describe('Student Registration Validation', () => {
    test('accepts valid registration payload', () => {
      const validPayload = {
        full_name: 'John Doe',
        email: 'john.doe@campus.edu',
        password: 'Password123!',
        student_identifier: '1MS21CS001',
        department_id: 2
      };

      const result = registerSchema.safeParse(validPayload);
      assert.equal(result.success, true);
    });

    test('rejects registration with password exceeding 72 characters', () => {
      const longPassPayload = {
        full_name: 'John Doe',
        email: 'john.doe@campus.edu',
        password: 'A'.repeat(73),
        student_identifier: '1MS21CS001'
      };

      const result = registerSchema.safeParse(longPassPayload);
      assert.equal(result.success, false);
      const issues = result.error.issues || result.error.errors;
      assert.ok(issues.some((e) => e.path.includes('password')));
    });

    test('rejects registration with short password (< 8 chars)', () => {
      const shortPassPayload = {
        full_name: 'Short Pass',
        email: 'short@campus.edu',
        password: 'short',
        student_identifier: '1MS21CS999'
      };

      const result = registerSchema.safeParse(shortPassPayload);
      assert.equal(result.success, false);
      const issues = result.error.issues || result.error.errors;
      assert.ok(issues.some((e) => e.path.includes('password')));
    });

    test('strictly rejects privilege-escalation role fields', () => {
      const payloads = [
        { role: 'Administrator' },
        { role_id: 4 },
        { role_name: 'Staff' },
        { roles: ['Administrator'] }
      ];

      for (const extra of payloads) {
        const payload = {
          full_name: 'Hacker',
          email: 'hacker@campus.edu',
          password: 'Password123!',
          student_identifier: '1MS21CS666',
          ...extra
        };

        const result = registerSchema.safeParse(payload);
        assert.equal(result.success, false, `Must reject payload containing ${Object.keys(extra)[0]}`);
      }
    });

    test('rejects invalid department ID formats', () => {
      const invalidDeptPayload = {
        full_name: 'Student',
        email: 'student@campus.edu',
        password: 'Password123!',
        student_identifier: '1MS21CS001',
        department_id: -5 // Negative ID
      };

      const result = registerSchema.safeParse(invalidDeptPayload);
      assert.equal(result.success, false);
    });
  });

  describe('Login Validation', () => {
    test('accepts valid credentials', () => {
      const result = loginSchema.safeParse({
        email: 'user@campus.edu',
        password: 'ValidPassword123!'
      });
      assert.equal(result.success, true);
    });

    test('rejects login with password exceeding 72 characters', () => {
      const result = loginSchema.safeParse({
        email: 'user@campus.edu',
        password: 'A'.repeat(73)
      });
      assert.equal(result.success, false);
    });
  });
});
