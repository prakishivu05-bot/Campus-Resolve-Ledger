import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config();

/**
 * Validates database configuration.
 * Does not fall back to insecure defaults (e.g. root with blank password).
 * Supports optional TLS for managed cloud MySQL when DB_SSL=true.
 */
export function getDbConfig(env = process.env) {
  const {
    DB_HOST,
    DB_PORT,
    DB_USER,
    DB_PASSWORD,
    DB_NAME,
    DB_CONNECTION_LIMIT,
    DB_SSL,
    DB_SSL_CA,
    DB_SSL_CA_PATH
  } = env;

  const missing = [];
  if (!DB_HOST) missing.push('DB_HOST');
  if (!DB_USER) missing.push('DB_USER');
  if (DB_PASSWORD === undefined || DB_PASSWORD === '') missing.push('DB_PASSWORD');
  if (!DB_NAME) missing.push('DB_NAME');

  if (missing.length > 0) {
    throw new Error(
      `[Database Configuration Error] Incomplete database credentials in environment. Missing: ${missing.join(', ')}. ` +
      'Please configure explicit credentials in backend/.env.'
    );
  }

  const config = {
    host: DB_HOST,
    port: parseInt(DB_PORT, 10) || 3306,
    user: DB_USER,
    password: DB_PASSWORD,
    database: DB_NAME,
    waitForConnections: true,
    connectionLimit: parseInt(DB_CONNECTION_LIMIT, 10) || 10,
    queueLimit: 0,
    charset: 'utf8mb4',
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000
  };

  if (String(DB_SSL || '').toLowerCase() === 'true') {
    const sslConfig = { rejectUnauthorized: true };
    if (DB_SSL_CA && String(DB_SSL_CA).trim()) {
      sslConfig.ca = String(DB_SSL_CA).replace(/\\n/g, '\n');
    } else if (DB_SSL_CA_PATH && String(DB_SSL_CA_PATH).trim()) {
      const resolvedCaPath = path.resolve(String(DB_SSL_CA_PATH).trim());
      try {
        sslConfig.ca = fs.readFileSync(resolvedCaPath, 'utf8');
      } catch {
        throw new Error(
          `[Database Configuration Error] Unable to read DB_SSL_CA_PATH file at '${resolvedCaPath}'.`
        );
      }
    }
    config.ssl = sslConfig;
  }

  return config;
}

/**
 * Creates connection pool safely.
 * If credentials are not yet configured (e.g., during initial setup or isolated unit tests),
 * it returns a deferred pool object that throws a descriptive error upon attempted connection.
 */
let pool;
try {
  const config = getDbConfig();
  pool = mysql.createPool(config);
} catch (configError) {
  // Provide safe deferred pool so importing this file doesn't crash test suites or offline tools
  pool = {
    isConfigured: false,
    configError,
    getConnection: async () => {
      throw configError;
    },
    query: async () => {
      throw configError;
    },
    execute: async () => {
      throw configError;
    },
    end: async () => {}
  };
}

export default pool;
