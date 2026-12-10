/**
 * Guarded Migration 008 CLI Runner (for campus_resolve_ledger_crl_restore_test ONLY).
 * Usage (only after backup confirmation and explicit user approval):
 *   ALLOW_MIGRATION_008=true MIGRATION_008_BACKUP_CONFIRMED=true node scripts/apply_migration_008.js
 */
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMigration008 } from '../src/utils/migration008-runner.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const sqlFilePath = path.resolve(__dirname, '../migrations/008_phase2_enhancements.sql');
  await runMigration008({
    env: process.env,
    connect: (opts) => mysql.createConnection(opts),
    sqlFilePath
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[Migration 008 Error]', err.message);
    process.exit(1);
  });
}
