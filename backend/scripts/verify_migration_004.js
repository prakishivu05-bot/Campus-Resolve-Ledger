import pool from '../src/config/database.js';
import { inspectMigration004State } from '../src/utils/migration004-verifier.js';

async function main() {
  const mode = process.argv.includes('--postflight') ? 'postflight' : 'preflight';
  const state = await inspectMigration004State(pool);

  console.log(`=== MIGRATION 004 ${mode.toUpperCase()} CHECK ===`);
  console.log(JSON.stringify(state, null, 2));

  if (mode === 'preflight') {
    if (state.status === 'partial') {
      console.error('PREFLIGHT FAILED: Partial migration 004 state detected. Manual remediation required.');
      process.exitCode = 2;
    } else if (state.status === 'applied') {
      console.log('PREFLIGHT: Migration 004 is already completely applied (skipping re-execution).');
    } else {
      console.log('PREFLIGHT PASSED: Database is clean_unapplied and ready for migration 004.');
    }
  } else {
    if (state.status !== 'applied') {
      console.error(`POSTFLIGHT FAILED: Expected status 'applied', got '${state.status}'.`);
      process.exitCode = 1;
    } else {
      console.log('POSTFLIGHT PASSED: All migration 004 columns, indexes, FKs, and reminder_dispatches verified.');
    }
  }

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
