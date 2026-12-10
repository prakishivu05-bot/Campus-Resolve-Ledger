/**
 * Guarded Migration 006 CLI Runner (for privileged crl_migrator rehearsal ONLY).
 * Usage (only after Migration 005 is applied to campus_resolve_ledger_crl_restore_test):
 *   ALLOW_MIGRATION_006=true MIGRATION_006_BACKUP_CONFIRMED=true node scripts/apply_migration_006.js
 */
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { runMigration006 } from '../src/utils/migration006-runner.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const sqlFilePath = path.resolve(__dirname, '../migrations/006_six_role_workflow_and_management_routing.sql');
  await runMigration006({
    env: process.env,
    connect: (opts) => mysql.createConnection(opts),
    sqlFilePath
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[Migration 006 Error]', err.message);
    process.exit(1);
  });
}
