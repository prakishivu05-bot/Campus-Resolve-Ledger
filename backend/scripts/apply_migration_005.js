/**
 * Guarded Migration 005 CLI Runner (for privileged crl_migrator execution ONLY).
 * Usage (only after verified snapshot backup and explicit authorization):
 *   ALLOW_MIGRATION_005=true MIGRATION_005_BACKUP_CONFIRMED=true node scripts/apply_migration_005.js
 */
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMigration005 } from '../src/utils/migration005-runner.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const sqlFilePath = path.resolve(__dirname, '../migrations/005_lifecycle_triage_and_dual_confirmation.sql');
  await runMigration005({
    env: process.env,
    connect: (opts) => mysql.createConnection(opts),
    sqlFilePath
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[Migration 005 Error]', err.message);
    process.exit(1);
  });
}
