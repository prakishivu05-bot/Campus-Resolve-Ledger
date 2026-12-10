import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import {
  extractKeywords,
  scoreCandidate,
  DuplicateDetectionService
} from '../src/services/duplicate-detection.service.js';

describe('Task 68 — Duplicate Detection Reliability & Security Hardening (Mocked, Zero MySQL)', () => {
  test('1. Unicode/multilingual keywords preserved & same-title different-problem false positive rejected', () => {
    const unicodeKw = extractKeywords('प्रोजेक्टर खराब प्रयोगशाला 302');
    assert.ok(unicodeKw.length >= 3);

    const stopwordOnly = extractKeywords('the and for with please help fix urgent issue');
    assert.equal(stopwordOnly.length, 0);

    // Same title, completely different description problems -> must NOT match
    const falsePos = scoreCandidate(
      {
        title: 'Lab 3 issue',
        description: 'Ceiling projector lamp flickers and shuts off during lectures.',
        category_id: 1,
        department_id: 10,
        location: 'Lab 3'
      },
      {
        title: 'Lab 3 issue',
        description: 'Drinking water cooler pipe leaking near entrance door.',
        category_id: 1,
        department_id: 10,
        location: 'Lab 3'
      }
    );
    assert.equal(falsePos, null);

    // Nearly identical complaint -> likely_duplicate on 0..100 scale
    const truePos = scoreCandidate(
      {
        title: 'Ceiling projector flickering in Lab 3',
        description: 'Projector lamp shuts off after two minutes in Lab 3.',
        category_id: 1,
        department_id: 10,
        location: 'Lab 3'
      },
      {
        title: 'Projector flickering in Lab 3',
        description: 'Lab 3 ceiling projector shuts off after two minutes.',
        category_id: 1,
        department_id: 10,
        location: 'Lab 3'
      }
    );
    assert.ok(truePos);
    assert.equal(truePos.match_type, 'likely_duplicate');
    assert.ok(truePos.similarity_score >= 60 && truePos.similarity_score <= 100);
  });

  test('2. Concurrent duplicate review submissions serialize via FOR UPDATE without duplicating rows or mutating complaints', async () => {
    const reviews = [];
    const audits = [];
    const complaints = [
      { id: 101, complaint_code: 'CLR-0101', student_id: 6, department_id: 10, title: 'Projector flickering', description: 'Projector lamp shuts off in Lab 3', status: 'in_progress' },
      { id: 102, complaint_code: 'CLR-0102', student_id: 7, department_id: 10, title: 'Projector flickering', description: 'Lab 3 projector lamp shuts off', status: 'submitted' }
    ];

    let txQueue = Promise.resolve();
    const queryImpl = async (sql, params = []) => {
      if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
        const found = complaints.find((c) => c.id === Number(params[0]));
        return [found ? [{ ...found }] : []];
      }
      if (sql.includes('FROM complaint_status_history') || sql.includes('FROM complaint_assignments')) return [[]];
      if (sql.includes('FROM attachments')) return [[]];
      if (sql.includes('SELECT id, review_status FROM duplicate_reviews')) {
        const found = reviews.find(
          (r) =>
            (r.complaint_id === Number(params[0]) && r.potential_duplicate_id === Number(params[1])) ||
            (r.complaint_id === Number(params[2]) && r.potential_duplicate_id === Number(params[3]))
        );
        return [found ? [{ id: found.id, review_status: found.review_status }] : []];
      }
      if (sql.includes('INSERT INTO duplicate_reviews')) {
        const id = reviews.length + 1;
        reviews.push({
          id,
          complaint_id: Number(params[0]),
          potential_duplicate_id: Number(params[1]),
          review_status: params[3],
          reviewed_by: params[4]
        });
        return [{ insertId: id }];
      }
      if (sql.includes('UPDATE duplicate_reviews')) {
        const found = reviews.find((r) => r.id === Number(params[3]));
        if (found) found.review_status = params[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        audits.push(params);
        return [{ insertId: audits.length }];
      }
      return [[]];
    };

    const dbPool = {
      query: queryImpl,
      getConnection: async () => {
        const prev = txQueue;
        let rel;
        txQueue = new Promise((r) => { rel = r; });
        await prev;
        return {
          beginTransaction: async () => {},
          commit: async () => {},
          rollback: async () => {},
          release: () => rel(),
          query: queryImpl
        };
      }
    };

    const hod = { id: 2, role: 'Department Head', department_id: 10 };
    const [r1, r2] = await Promise.all([
      DuplicateDetectionService.recordDuplicateReview(101, { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'First' }, hod, null, dbPool),
      DuplicateDetectionService.recordDuplicateReview(101, { potential_duplicate_id: 102, decision: 'not_duplicate', review_notes: 'Updated' }, hod, null, dbPool)
    ]);
    assert.equal(reviews.length, 1);
    assert.equal(r1.id, r2.id);
    assert.equal(complaints[0].status, 'in_progress');
    assert.equal(complaints[1].status, 'submitted');
    assert.equal(audits.length, 2);
  });

  test('3. Rate limiter enforces 429 on /api/complaints/detect-related and rejects invalid payloads with 400', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origForce = process.env.FORCE_DUPLICATE_RATE_LIMIT;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task68_hardening_secret_32_chars!';
    process.env.FORCE_DUPLICATE_RATE_LIMIT = 'true';
    pool.query = async () => [[{ id: 6, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 10 }]];

    const { default: complaintRoutes } = await import(`../src/routes/complaint.routes.js?t=${Date.now()}`);
    const app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/api/complaints/detect-related`;
    const token = signToken({ userId: 6, roleName: 'Student' });

    try {
      // Invalid payload (empty title -> 400)
      const bad = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: '' })
      });
      assert.equal(bad.status, 400);

      // Exceed 30 req/min limit -> 429
      let got429 = false;
      for (let i = 0; i < 31; i++) {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ title: 'Help', description: 'Short' })
        });
        if (r.status === 429) {
          got429 = true;
          break;
        }
      }
      assert.equal(got429, true);
    } finally {
      await new Promise((r) => server.close(r));
      process.env.JWT_SECRET = origSecret;
      process.env.FORCE_DUPLICATE_RATE_LIMIT = origForce;
      pool.query = origQuery;
    }
  });
});
