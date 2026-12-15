import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../src/utils/seed-reference-snapshot.json');

const PROTECTED_DATABASES = new Set([
  'campus_resolve_ledger',
  'campus_resolve_ledger_crl',
  'eventsphere_db'
]);

async function promptPassword(promptText) {
  if (!process.stdin.isTTY) {
    throw new Error('DB_PASSWORD is required when running non-interactively.');
  }
  return new Promise((resolve) => {
    process.stdout.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let password = '';
    const onData = (ch) => {
      if (ch === '\n' || ch === '\r' || ch === '\u0004') {
        stdin.setRawMode(wasRaw);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        resolve(password);
      } else if (ch === '\u0003') {
        stdin.setRawMode(wasRaw);
        stdin.pause();
        stdin.removeListener('data', onData);
        process.stdout.write('\n');
        process.exit(130);
      } else if (ch === '\u0008' || ch === '\x7f') {
        if (password.length > 0) {
          password = password.slice(0, -1);
          process.stdout.write('\b \b');
        }
      } else {
        password += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const host = String(process.env.DB_HOST || '127.0.0.1').trim();
  const port = Number(process.env.DB_PORT || 3306) || 3306;
  const database = String(process.env.DB_NAME || 'campus_resolve_ledger_crl_restore_test').trim();
  const user = String(process.env.DB_USER || 'crl_restore_app').trim();

  if (PROTECTED_DATABASES.has(database.toLowerCase())) {
    throw new Error(`Refusing to export from protected database '${database}'.`);
  }

  const password = process.env.DB_PASSWORD || await promptPassword(`Enter password for ${user}@${host} (${database}): `);
  if (!password) {
    throw new Error('Database password cannot be empty.');
  }

  const conn = await mysql.createConnection({ host, port, user, password, database });
  try {
    const [[dbRow]] = await conn.query('SELECT DATABASE() AS db_name');
    if (PROTECTED_DATABASES.has(String(dbRow?.db_name || '').toLowerCase())) {
      throw new Error(`Connected to protected database '${dbRow?.db_name}'; aborting.`);
    }

    const [roles] = await conn.query(
      'SELECT role_name, description FROM roles ORDER BY id ASC'
    );
    const [categories] = await conn.query(
      'SELECT category_name, description FROM categories WHERE is_active = 1 ORDER BY id ASC'
    );
    const [departments] = await conn.query(
      'SELECT department_name, description FROM departments WHERE is_active = 1 ORDER BY id ASC'
    );

    let externalDepartments = [];
    const [[extExists]] = await conn.query(
      `SELECT COUNT(*) AS cnt FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'external_departments'`
    );
    if (Number(extExists?.cnt || 0) > 0) {
      const [extRows] = await conn.query(
        'SELECT department_key, department_name, description FROM external_departments WHERE is_active = 1 ORDER BY id ASC'
      );
      externalDepartments = extRows || [];
    }

    // Explicitly sanitized: zero users, zero password hashes, zero complaints, zero personal emails
    const snapshot = {
      sanitized: true,
      containsUserData: false,
      roles: (roles || []).map((r) => ({ role_name: r.role_name, description: r.description || '' })),
      categories: (categories || []).map((c) => ({ category_name: c.category_name, description: c.description || '' })),
      departments: (departments || []).map((d) => ({ department_name: d.department_name, description: d.description || '' })),
      external_departments: externalDepartments.map((e) => ({
        department_key: e.department_key,
        department_name: e.department_name,
        description: e.description || ''
      }))
    };

    fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    console.log(
      `[Export Reference Seed] Wrote sanitized snapshot to ${OUTPUT_PATH} ` +
      `(roles=${snapshot.roles.length}, categories=${snapshot.categories.length}, ` +
      `departments=${snapshot.departments.length}, external_departments=${snapshot.external_departments.length}).`
    );
  } finally {
    await conn.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('[Export Reference Seed Error]', err?.message || 'Failed to export reference seed.');
  process.exitCode = 1;
});
