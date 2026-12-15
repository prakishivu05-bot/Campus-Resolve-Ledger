import dotenv from 'dotenv';
import pool from '../src/config/database.js';
import { seedDatabase } from '../src/utils/database-seeder.js';

dotenv.config();

async function main() {
  try {
    const summary = await seedDatabase(pool, {
      env: process.env,
      argv: process.argv.slice(2)
    });

    console.log('[DB Seed] Completed successfully.');
    console.log(
      JSON.stringify(
        {
          database: summary.database,
          dryRun: summary.dryRun,
          rolesInserted: summary.rolesInserted,
          categoriesInserted: summary.categoriesInserted,
          departmentsInserted: summary.departmentsInserted,
          externalDepartmentsInserted: summary.externalDepartmentsInserted,
          usersInserted: summary.usersInserted,
          usersSkipped: summary.usersSkipped,
          hodLinked: summary.hodLinked
        },
        null,
        2
      )
    );
  } catch (err) {
    console.error('[DB Seed Error]', err?.message || 'Database seeding failed.');
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

main();
