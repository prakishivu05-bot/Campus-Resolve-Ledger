/**
 * Guarded Migration 004 Runner (for privileged crl_migrator / root execution only).
 * Usage:
 *   DB_USER=crl_migrator DB_PASSWORD=... node scripts/apply_migration_004.js
 */
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import { inspectMigration004State } from '../src/utils/migration004-verifier.js';

dotenv.config();

async function run() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 3306,
    user: process.env.DB_MIGRATOR_USER || process.env.DB_USER,
    password: process.env.DB_MIGRATOR_PASSWORD || process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'campus_resolve_ledger_crl',
    multipleStatements: true
  });

  try {
    const pre = await inspectMigration004State(conn);
    if (pre.status === 'applied') {
      console.log('Migration 004 already applied. Skipping duplicate execution.');
      return;
    }
    if (pre.status === 'partial') {
      throw new Error(`Partial migration 004 state detected: ${JSON.stringify(pre)}`);
    }

    const sqlPath = path.resolve(process.cwd(), 'migrations/004_escalation_and_reminders.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');
    await conn.query(sql);

    const post = await inspectMigration004State(conn);
    if (post.status !== 'applied') {
      throw new Error(`Postflight verification failed: ${JSON.stringify(post)}`);
    }
    console.log('Migration 004 applied and postflight verified successfully.');
  } finally {
    await conn.end();
  }
}

run().catch((err) => {
  console.error('[Migration 004 Error]', err.message);
  process.exit(1);
});
