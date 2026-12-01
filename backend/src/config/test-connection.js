import pool from './database.js';

/**
 * Diagnostic test utility to verify MySQL connectivity.
 * Safe for console logging: never exposes secrets or passwords.
 */
async function testConnection() {
  console.log('[DB Test] Initializing MySQL connection test...');
  console.log(`[DB Test] Target Host: ${process.env.DB_HOST || 'localhost'}:${process.env.DB_PORT || 3306}`);
  console.log(`[DB Test] Target Database: ${process.env.DB_NAME || 'campus_resolve_ledger_crl'}`);
  console.log(`[DB Test] Database User: ${process.env.DB_USER || 'root'}`);

  let connection;
  try {
    connection = await pool.getConnection();
    console.log('[DB Test] Connection successfully established with MySQL server.');

    const [rows] = await connection.query('SELECT 1 AS status, VERSION() AS mysql_version;');
    if (rows && rows.length > 0) {
      console.log(`[DB Test] Server responded. MySQL Version: ${rows[0].mysql_version}`);
      console.log('[DB Test] Query verification: SELECT 1 successful.');
    }

    console.log('[DB Test] SUCCESS: Database connection pool is operational.');
    connection.release();
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error('[DB Test] FAILURE: Could not connect to the database.');
    console.error(`[DB Test] Error Code: ${error.code || 'UNKNOWN'}`);
    console.error(`[DB Test] Error Message: ${error.message}`);
    if (connection) connection.release();
    await pool.end();
    process.exit(1);
  }
}

testConnection();
