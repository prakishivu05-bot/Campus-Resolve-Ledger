import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, comparePassword, BCRYPT_SALT_ROUNDS, BCRYPT_MAX_BYTES } from '../src/utils/password.js';

describe('Password Utility & Hardening Tests', () => {
  test('uses bcrypt cost factor of 12 or higher', async () => {
    assert.ok(BCRYPT_SALT_ROUNDS >= 12, 'Cost factor must be at least 12');
    const hash = await hashPassword('ValidPassword123!');
    assert.match(hash, /^\$2[ab]\$12\$/, 'Hash format must reflect work factor 12');
  });

  test('successfully hashes and compares valid passwords', async () => {
    const raw = 'SecureStudentPass456!';
    const hash = await hashPassword(raw);

    const isMatch = await comparePassword(raw, hash);
    assert.equal(isMatch, true);

    const isMismatch = await comparePassword('DifferentPassword123!', hash);
    assert.equal(isMismatch, false);
  });

  test('enforces bcrypt 72-byte boundary limit on hashing', async () => {
    // 72 bytes password
    const exact72Bytes = 'A'.repeat(72);
    const hash = await hashPassword(exact72Bytes);
    assert.ok(hash);
    const isMatch = await comparePassword(exact72Bytes, hash);
    assert.equal(isMatch, true);

    // 73 bytes password exceeds boundary
    const over72Bytes = 'A'.repeat(73);
    await assert.rejects(
      async () => hashPassword(over72Bytes),
      /exceeds bcrypt maximum length of 72 bytes/,
      'Must reject passwords exceeding 72 bytes'
    );

    // Comparing over-length password returns false
    const matchOverLength = await comparePassword(over72Bytes, hash);
    assert.equal(matchOverLength, false);
  });

  test('safely handles malformed hashes and edge cases without throwing', async () => {
    const malformedHash = 'not_a_valid_bcrypt_hash';
    const result = await comparePassword('Password123!', malformedHash);
    assert.equal(result, false, 'Invalid hash should return false safely');

    assert.equal(await comparePassword(null, '$2b$12$fake'), false);
    assert.equal(await comparePassword('Password123!', null), false);
    assert.equal(await comparePassword('', '$2b$12$fake'), false);
  });
});
