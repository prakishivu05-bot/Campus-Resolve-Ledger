import mysql from 'mysql2/promise';
import pool from './database.js';

/**
 * Safely prompts for a password via stdin if running interactively.
 */
async function promptPassword(promptText) {
  if (!process.stdin.isTTY) return null;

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
        resolve(password.trim());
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
        process.stdout.write('*');
      }
    };
    stdin.on('data', onData);
  });
}

/**
 * Retrieves privileged verification credentials from environment or CLI arguments.
 */
function getVerifyCredentials() {
  const args = process.argv.slice(2);
  let user = process.env.VERIFY_DB_USER || process.env.DB_MIGRATOR_USER || null;
  let password = process.env.VERIFY_DB_PASSWORD || process.env.DB_MIGRATOR_PASSWORD || null;

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--verify-user' || args[i] === '--user') && args[i + 1]) {
      user = args[i + 1];
    }
    if ((args[i] === '--verify-password' || args[i] === '--password') && args[i + 1]) {
      password = args[i + 1];
    }
  }

  if (!user && password) {
    user = 'crl_migrator';
  }

  return { user, password };
}

async function verifyDatabase() {
  console.log('\n[DB Verification] Starting comprehensive database verification...');
  let connection;

  try {
    connection = await pool.getConnection();

    // 1. Verify current database name
    const [dbResult] = await connection.query('SELECT DATABASE() AS current_db;');
    const currentDb = dbResult[0].current_db;
    console.log(`[DB Verification] Connected database: ${currentDb}`);

    if (currentDb !== 'campus_resolve_ledger_crl') {
      throw new Error(
        `CRITICAL: Connected to unexpected database '${currentDb}'. Target must be 'campus_resolve_ledger_crl'.`
      );
    }

    // 2. Verify tables count and list
    const [tables] = await connection.query(
      `SELECT table_name 
       FROM information_schema.tables 
       WHERE table_schema = ? 
       ORDER BY table_name;`,
      [currentDb]
    );

    console.log(`[DB Verification] Total tables present: ${tables.length}`);
    const tableNames = tables.map((t) => t.table_name || t.TABLE_NAME);
    console.log(`[DB Verification] Tables: ${tableNames.join(', ')}`);

    const expected16Tables = [
      'roles',
      'departments',
      'users',
      'categories',
      'complaints',
      'complaint_assignments',
      'commitments',
      'deadline_extensions',
      'resolutions',
      'attachments',
      'resolution_verifications',
      'escalations',
      'notifications',
      'audit_logs',
      'duplicate_reviews',
      'complaint_status_history'
    ];

    const missingTables = expected16Tables.filter((t) => !tableNames.includes(t));
    if (missingTables.length > 0) {
      throw new Error(`Missing expected tables: ${missingTables.join(', ')}`);
    }
    console.log('[DB Verification] All 16 core architecture tables verified.');

    // 3. Verify Trigger trg_commitments_prevent_original_deadline_update
    // Note: In MySQL 8, querying information_schema.triggers requires TRIGGER or SUPER privilege.
    // The application user (crl_app) intentionally lacks TRIGGER privilege under least-privilege principles.
    // Trigger verification uses an ephemeral privileged connection (crl_migrator or root).
    let creds = getVerifyCredentials();

    // Check if the current application connection can see triggers (e.g. if run as a privileged user)
    const [appTriggers] = await connection.query(
      `SELECT trigger_name, event_manipulation, event_object_table, action_timing 
       FROM information_schema.triggers 
       WHERE trigger_schema = ? AND trigger_name = 'trg_commitments_prevent_original_deadline_update';`,
      [currentDb]
    );

    if (appTriggers && appTriggers.length > 0) {
      const t = appTriggers[0];
      console.log(
        `[DB Verification] Trigger '${t.trigger_name || t.TRIGGER_NAME}' verified (Timing: ${t.action_timing || t.ACTION_TIMING}, Event: ${t.event_manipulation || t.EVENT_MANIPULATION}, Table: ${t.event_object_table || t.EVENT_OBJECT_TABLE}) via active connection.`
      );
    } else {
      // crl_app cannot see trigger metadata due to lack of TRIGGER privilege. Prompt or connect via privileged credentials.
      if (!creds.password && process.stdin.isTTY) {
        console.log(
          `[DB Verification] Note: Connected user '${process.env.DB_USER}' lacks TRIGGER privilege (least-privilege).`
        );
        console.log(
          "[DB Verification] To query information_schema.triggers in MySQL 8, a privileged connection is required."
        );
        const inputPassword = await promptPassword(
          "Enter password for 'crl_migrator' to verify trigger (masked): "
        );
        if (inputPassword) {
          creds = { user: creds.user || 'crl_migrator', password: inputPassword };
        }
      }

      if (creds.password) {
        const verifyUser = creds.user || 'crl_migrator';
        let verifyConn;
        try {
          verifyConn = await mysql.createConnection({
            host: process.env.DB_HOST || 'localhost',
            port: parseInt(process.env.DB_PORT, 10) || 3306,
            user: verifyUser,
            password: creds.password,
            database: currentDb
          });

          const [privTriggers] = await verifyConn.query(
            `SELECT trigger_name, event_manipulation, event_object_table, action_timing 
             FROM information_schema.triggers 
             WHERE trigger_schema = ? AND trigger_name = 'trg_commitments_prevent_original_deadline_update';`,
            [currentDb]
          );

          if (!privTriggers || privTriggers.length === 0) {
            throw new Error(
              "Trigger 'trg_commitments_prevent_original_deadline_update' is missing in target database."
            );
          }

          const t = privTriggers[0];
          console.log(
            `[DB Verification] Trigger '${t.trigger_name || t.TRIGGER_NAME}' verified (Timing: ${t.action_timing || t.ACTION_TIMING}, Event: ${t.event_manipulation || t.EVENT_MANIPULATION}, Table: ${t.event_object_table || t.EVENT_OBJECT_TABLE}) via privileged verification connection ('${verifyUser}').`
          );
        } finally {
          if (verifyConn) await verifyConn.end();
        }
      } else {
        throw new Error(
          "Trigger 'trg_commitments_prevent_original_deadline_update' could not be viewed by application user '" +
            process.env.DB_USER +
            "'. In MySQL 8, information_schema.triggers requires the TRIGGER privilege (which crl_app intentionally lacks under least-privilege).\n" +
            "To verify trigger existence using an ephemeral privileged connection without storing passwords in .env, run:\n" +
            "  $env:VERIFY_DB_PASSWORD='<crl_migrator_password>'; npm run db:verify; $env:VERIFY_DB_PASSWORD=$null\n" +
            "  or pass via CLI: node src/config/verify-database.js --verify-password <password>"
        );
      }
    }

    // 4. Verify unique constraint on users.student_identifier (Migration 003)
    const [indexes] = await connection.query(
      `SELECT index_name, non_unique 
       FROM information_schema.statistics 
       WHERE table_schema = ? AND table_name = 'users' AND index_name = 'uq_users_student_identifier';`,
      [currentDb]
    );

    if (indexes.length === 0) {
      throw new Error("Unique index 'uq_users_student_identifier' is missing from 'users'.");
    }
    console.log("[DB Verification] Unique constraint 'uq_users_student_identifier' verified.");

    // 5. Verify seeded roles (Migration 002)
    const [roles] = await connection.query('SELECT id, role_name FROM roles ORDER BY id;');
    const roleNames = roles.map((r) => r.role_name);
    console.log(`[DB Verification] Seeded roles (${roles.length}): ${roleNames.join(', ')}`);

    const expectedRoles = ['Student', 'Staff', 'Department Head', 'Administrator'];
    const hasAllRoles = expectedRoles.every((r) => roleNames.includes(r));
    if (!hasAllRoles || roles.length !== 4) {
      throw new Error(`Unexpected role count or roles missing. Found: ${roleNames.join(', ')}`);
    }

    // 6. Verify seeded categories (Migration 002)
    const [categories] = await connection.query('SELECT count(*) as total FROM categories;');
    console.log(`[DB Verification] Seeded categories count: ${categories[0].total}`);

    // 7. Verify application user least-privilege permissions
    console.log(`[DB Verification] Connected user: ${process.env.DB_USER}`);
    try {
      await connection.query('CREATE TABLE __test_privilege_check (id INT);');
      console.warn('[DB Verification] WARNING: crl_app has DDL CREATE privilege.');
      await connection.query('DROP TABLE __test_privilege_check;');
    } catch (err) {
      if (err.code === 'ER_TABLEACCESS_DENIED_ERROR' || err.code === 'ER_SPECIFIC_ACCESS_DENIED_ERROR') {
        console.log('[DB Verification] Least-privilege verified: crl_app is correctly denied DDL privileges.');
      } else {
        console.log(`[DB Verification] DDL check response: ${err.message}`);
      }
    }

    console.log('\n[DB Verification] ALL VERIFICATION CHECKS PASSED.');
    connection.release();
    await pool.end();
    process.exit(0);
  } catch (error) {
    console.error(`\n[DB Verification] FAILED: ${error.message}`);
    if (connection) connection.release();
    await pool.end();
    process.exit(1);
  }
}

verifyDatabase();
