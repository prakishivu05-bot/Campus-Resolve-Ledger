import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  DEFAULT_SEED_CATEGORIES,
  DEFAULT_SEED_DEPARTMENTS,
  loadReferenceSnapshot,
  resolveSeedPassword,
  seedDatabase
} from '../src/utils/database-seeder.js';

function createMockDb({
  roles = [],
  categories = [],
  departments = [],
  users = [],
  hasExternalDepartmentsTable = true,
  hasApprovalStatusColumn = true
} = {}) {
  const state = {
    roles: roles.map((r) => ({ ...r })),
    categories: categories.map((c) => ({ ...c })),
    departments: departments.map((d) => ({ ...d })),
    externalDepartments: [],
    users: users.map((u) => ({ ...u })),
    committed: false,
    rolledBack: false,
    released: false
  };
  let nextId = 100;

  const conn = {
    beginTransaction: async () => {},
    commit: async () => { state.committed = true; },
    rollback: async () => { state.rolledBack = true; },
    release: () => { state.released = true; },
    query: async (sql, params = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT DATABASE()')) {
        return [[{ db_name: 'ci_mock_db' }]];
      }
      if (normalized === 'SELECT id, role_name FROM roles') {
        return [state.roles];
      }
      if (normalized.startsWith('INSERT INTO roles')) {
        const id = ++nextId;
        state.roles.push({ id, role_name: params[0], description: params[1] });
        return [{ insertId: id }];
      }
      if (normalized === 'SELECT id, category_name FROM categories') {
        return [state.categories];
      }
      if (normalized.startsWith('INSERT INTO categories')) {
        const id = ++nextId;
        state.categories.push({ id, category_name: params[0], description: params[1] });
        return [{ insertId: id }];
      }
      if (normalized.startsWith('SELECT id, department_name, department_head_id FROM departments')) {
        return [state.departments];
      }
      if (normalized.startsWith('INSERT INTO departments')) {
        const id = ++nextId;
        state.departments.push({ id, department_name: params[0], description: params[1], department_head_id: null });
        return [{ insertId: id }];
      }
      if (normalized.includes("TABLE_NAME = 'external_departments'")) {
        return [[{ cnt: hasExternalDepartmentsTable ? 1 : 0 }]];
      }
      if (normalized === 'SELECT department_key FROM external_departments') {
        return [state.externalDepartments];
      }
      if (normalized.startsWith('INSERT INTO external_departments')) {
        const id = ++nextId;
        state.externalDepartments.push({ id, department_key: params[0], department_name: params[1] });
        return [{ insertId: id }];
      }
      if (normalized.includes("COLUMN_NAME = 'approval_status'")) {
        return [[{ cnt: hasApprovalStatusColumn ? 1 : 0 }]];
      }
      if (normalized.startsWith('SELECT id FROM users WHERE email = ?')) {
        const found = state.users.filter((u) => u.email === params[0]);
        return [found];
      }
      if (normalized.startsWith('SELECT id FROM users WHERE student_identifier = ?')) {
        const found = state.users.filter((u) => u.student_identifier === params[0]);
        return [found];
      }
      if (normalized.startsWith('INSERT INTO users')) {
        const id = ++nextId;
        state.users.push({
          id,
          full_name: params[0],
          email: params[1],
          password_hash: params[2],
          role_id: params[3],
          department_id: params[4],
          student_identifier: params[5],
          phone: params[6],
          approval_status: hasApprovalStatusColumn ? 'approved' : undefined
        });
        return [{ insertId: id }];
      }
      if (normalized.startsWith('UPDATE departments SET department_head_id = ?')) {
        const dept = state.departments.find((d) => d.id === params[1] && !d.department_head_id);
        if (dept) dept.department_head_id = params[0];
        return [{ affectedRows: dept ? 1 : 0 }];
      }
      throw new Error(`Unexpected SQL in mock: ${normalized}`);
    }
  };

  return {
    pool: { getConnection: async () => conn },
    state
  };
}

describe('Database Seeder (backend/src/utils/database-seeder.js)', () => {
  test('resolveSeedPassword requires strong SEED_DEFAULT_PASSWORD and guards production', () => {
    assert.throws(
      () => resolveSeedPassword({ env: { NODE_ENV: 'production' }, argv: ['--dev-default'] }),
      /SEED_DEFAULT_PASSWORD is required/
    );
    assert.throws(
      () => resolveSeedPassword({ env: { SEED_DEFAULT_PASSWORD: 'short' }, argv: [] }),
      /at least 8 characters/
    );
    assert.equal(
      resolveSeedPassword({ env: { NODE_ENV: 'development' }, argv: ['--dev-default'] }),
      'TestPass@123'
    );
    assert.equal(
      resolveSeedPassword({ env: { NODE_ENV: 'production', SEED_DEFAULT_PASSWORD: 'StrongSeedPassword@2026' }, argv: [] }),
      'StrongSeedPassword@2026'
    );
  });

  test('seedDatabase populates empty post-008 DB idempotently with hashed passwords and never duplicates', async () => {
    const { pool, state } = createMockDb();
    const env = { NODE_ENV: 'production', SEED_DEFAULT_PASSWORD: 'StrongSeedPassword@2026' };

    const first = await seedDatabase(pool, { env });
    assert.equal(first.rolesInserted, 6);
    assert.equal(first.categoriesInserted, DEFAULT_SEED_CATEGORIES.length);
    assert.equal(first.departmentsInserted, DEFAULT_SEED_DEPARTMENTS.length);
    assert.equal(first.externalDepartmentsInserted, 2);
    assert.equal(first.usersInserted.length, 6);
    assert.equal(first.usersSkipped.length, 0);
    assert.equal(first.hodLinked, true);
    assert.equal(state.committed, true);
    assert.equal(state.released, true);

    // Every inserted user password must be a valid bcrypt hash matching SEED_DEFAULT_PASSWORD
    for (const u of state.users) {
      assert.ok(u.password_hash.startsWith('$2'));
      assert.equal(await bcrypt.compare('StrongSeedPassword@2026', u.password_hash), true);
      assert.equal(u.approval_status, 'approved');
    }

    // Re-running must be strictly idempotent without overwriting existing passwords
    const originalHash = state.users[0].password_hash;
    const second = await seedDatabase(pool, {
      env: { NODE_ENV: 'production', SEED_DEFAULT_PASSWORD: 'AnotherPassword@2026' }
    });
    assert.equal(second.rolesInserted, 0);
    assert.equal(second.categoriesInserted, 0);
    assert.equal(second.departmentsInserted, 0);
    assert.equal(second.externalDepartmentsInserted, 0);
    assert.equal(second.usersInserted.length, 0);
    assert.equal(second.usersSkipped.length, 6);
    assert.equal(state.users[0].password_hash, originalHash);
  });

  test('seedDatabase supports pre-006 schema (Staff/Department Head/Administrator) and dry-run rollback', async () => {
    const { pool, state } = createMockDb({
      roles: [
        { id: 1, role_name: 'Student' },
        { id: 2, role_name: 'Staff' },
        { id: 3, role_name: 'Department Head' },
        { id: 4, role_name: 'Administrator' }
      ],
      hasExternalDepartmentsTable: false,
      hasApprovalStatusColumn: false
    });

    const dry = await seedDatabase(pool, {
      env: { NODE_ENV: 'development' },
      argv: ['--dev-default', '--dry-run']
    });
    assert.equal(dry.dryRun, true);
    assert.equal(state.rolledBack, true);
    assert.equal(state.committed, false);
    assert.equal(state.users.length, 0);

    const applied = await seedDatabase(pool, {
      env: { NODE_ENV: 'development' },
      argv: ['--dev-default']
    });
    assert.equal(applied.externalDepartmentsInserted, 0);
    assert.equal(applied.usersInserted.length, 6);
    assert.equal(state.users.every((u) => u.approval_status === undefined), true);
  });

  test('seed-reference-snapshot.json is sanitized and loads all reference tables without user PII', () => {
    const snap = loadReferenceSnapshot();
    assert.equal(snap.roles.length >= 6, true);
    assert.equal(snap.categories.length >= 8, true);
    assert.equal(snap.departments.length >= 6, true);
    assert.equal(snap.external_departments.length >= 2, true);
    assert.equal(JSON.stringify(snap).includes('password_hash'), false);
    assert.equal(JSON.stringify(snap).includes('official_email'), false);
  });
});
