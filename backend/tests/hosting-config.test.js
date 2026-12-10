import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getDbConfig } from '../src/config/database.js';

describe('Task 34 — Hosting & MySQL TLS Configuration Tests', () => {
  const baseEnv = {
    DB_HOST: 'localhost',
    DB_PORT: '3306',
    DB_USER: 'crl_app',
    DB_PASSWORD: 'test-only-placeholder-value',
    DB_NAME: 'campus_resolve_ledger_crl',
    DB_CONNECTION_LIMIT: '10'
  };

  test('local non-TLS MySQL config omits ssl when DB_SSL is unset or false', () => {
    const cfgUnset = getDbConfig({ ...baseEnv });
    assert.equal(cfgUnset.ssl, undefined);

    const cfgFalse = getDbConfig({ ...baseEnv, DB_SSL: 'false' });
    assert.equal(cfgFalse.ssl, undefined);
  });

  test('cloud TLS MySQL config enforces rejectUnauthorized=true and supports inline DB_SSL_CA', () => {
    const cfg = getDbConfig({
      ...baseEnv,
      DB_HOST: 'cloud-mysql.example.com',
      DB_SSL: 'true',
      DB_SSL_CA: '-----BEGIN CERTIFICATE-----\\nTESTCERT\\n-----END CERTIFICATE-----'
    });

    assert.ok(cfg.ssl);
    assert.equal(cfg.ssl.rejectUnauthorized, true);
    assert.equal(cfg.ssl.ca, '-----BEGIN CERTIFICATE-----\nTESTCERT\n-----END CERTIFICATE-----');
  });

  test('cloud TLS MySQL config supports DB_SSL_CA_PATH and rejects missing CA file safely', () => {
    const tmpCa = path.join(os.tmpdir(), `crl-test-ca-${Date.now()}.pem`);
    fs.writeFileSync(tmpCa, '-----BEGIN CERTIFICATE-----\nFILECERT\n-----END CERTIFICATE-----');
    try {
      const cfg = getDbConfig({
        ...baseEnv,
        DB_SSL: 'true',
        DB_SSL_CA_PATH: tmpCa
      });
      assert.equal(cfg.ssl.rejectUnauthorized, true);
      assert.ok(cfg.ssl.ca.includes('FILECERT'));
    } finally {
      if (fs.existsSync(tmpCa)) fs.unlinkSync(tmpCa);
    }

    assert.throws(
      () =>
        getDbConfig({
          ...baseEnv,
          DB_SSL: 'true',
          DB_SSL_CA_PATH: path.join(os.tmpdir(), 'nonexistent-ca-cert-file.pem')
        }),
      (err) => err.message.includes('DB_SSL_CA_PATH')
    );
  });

  test('server.js binds to 0.0.0.0 and app.js configures bounded trust proxy hops', () => {
    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/server.js'), 'utf8');
    assert.ok(serverSrc.includes("'0.0.0.0'"));
    assert.ok(serverSrc.includes('app.listen(PORT, HOST'));

    const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/app.js'), 'utf8');
    assert.ok(appSrc.includes("app.set('trust proxy'"));
    assert.equal(appSrc.includes("app.set('trust proxy', true)"), false);
  });
});
