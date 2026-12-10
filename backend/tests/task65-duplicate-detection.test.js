import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';
import { errorHandler } from '../src/middleware/error-handler.js';
import complaintRoutes from '../src/routes/complaint.routes.js';
import { DuplicateDetectionService } from '../src/services/duplicate-detection.service.js';

function makeDuplicateMockDb() {
  const complaints = [
    {
      id: 101,
      complaint_code: 'CLR-0101',
      student_id: 6,
      category_id: 1,
      category_name: 'Infrastructure',
      department_id: 10,
      department_name: 'CSE',
      title: 'Projector flickering in Lab 3',
      description: 'The ceiling projector in Block A Lab 3 flickers and shuts off after two minutes.',
      location: 'Block A Lab 3',
      status: 'in_progress',
      current_assigned_to: 4,
      created_at: new Date()
    },
    {
      id: 102,
      complaint_code: 'CLR-0102',
      student_id: 7,
      category_id: 1,
      category_name: 'Infrastructure',
      department_id: 10,
      department_name: 'CSE',
      title: 'Projector shutting off in Lab 3',
      description: 'Block A Lab 3 projector lamp keeps flickering and turning off during lecture.',
      location: 'Block A Lab 3',
      status: 'submitted',
      current_assigned_to: 4,
      created_at: new Date()
    },
    {
      id: 103,
      complaint_code: 'CLR-0103',
      student_id: 8,
      category_id: 1,
      category_name: 'Infrastructure',
      department_id: 20,
      department_name: 'ECE',
      title: 'Broken chair in Seminar Hall',
      description: 'Three wooden chairs in the seminar hall back row have broken legs.',
      location: 'Seminar Hall',
      status: 'submitted',
      current_assigned_to: null,
      created_at: new Date()
    }
  ];

  const reviews = [];
  const audits = [];
  const queries = [];

  const queryImpl = async (sql, params = []) => {
    queries.push({ sql, params });

    if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
      const found = complaints.find((c) => c.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM complaint_status_history') || sql.includes('FROM complaint_assignments')) return [[]];
    if (sql.includes('FROM attachments') && sql.includes('WHERE complaint_id = ?')) return [[]];
    if (sql.includes('FROM complaints c') && sql.includes('LIMIT ?')) {
      const limit = Number(params[params.length - 1]);
      let filtered = [...complaints];
      if (sql.includes('c.id <> ?')) {
        filtered = filtered.filter((c) => c.id !== Number(params[0]));
      }
      if (sql.includes('ca.assigned_to = ?')) {
        const staffId = params.find((p, idx) => idx < params.length - 1 && Number(p) === 4);
        filtered = filtered.filter((c) => c.current_assigned_to === (staffId || 4));
      }
      if (sql.includes('c.department_id = ?')) {
        const deptParam = params.find((p) => Number(p) === 10 || Number(p) === 20);
        filtered = filtered.filter((c) => c.department_id === Number(deptParam));
      }
      return [filtered.slice(0, limit)];
    }
    if (sql.includes('FROM duplicate_reviews dr')) {
      return [reviews.filter((r) => r.complaint_id === Number(params[0]))];
    }
    if (sql.includes('SELECT id FROM duplicate_reviews')) {
      const found = reviews.find(
        (r) => r.complaint_id === Number(params[0]) && r.potential_duplicate_id === Number(params[1])
      );
      return [found ? [{ id: found.id }] : []];
    }
    if (sql.includes('INSERT INTO duplicate_reviews')) {
      const id = reviews.length + 1;
      reviews.push({
        id,
        complaint_id: Number(params[0]),
        potential_duplicate_id: Number(params[1]),
        similarity_score: params[2],
        review_status: params[3],
        reviewed_by: params[4],
        review_notes: params[5],
        reviewed_at: new Date()
      });
      return [{ insertId: id }];
    }
    if (sql.includes('UPDATE duplicate_reviews')) {
      const found = reviews.find((r) => r.id === Number(params[3]));
      if (found) {
        found.review_status = params[0];
        found.reviewed_by = params[1];
        found.review_notes = params[2];
      }
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      audits.push(params);
      return [{ insertId: audits.length }];
    }
    return [[]];
  };

  return {
    complaints,
    reviews,
    queries,
    dbPool: {
      query: queryImpl,
      getConnection: async () => ({
        beginTransaction: async () => {},
        commit: async () => {},
        rollback: async () => {},
        release: () => {},
        query: queryImpl
      })
    }
  };
}

describe('Task 65 — Related & Duplicate Complaint Detection Backend (Mocked, Zero MySQL)', () => {
  test('1. Detects similar complaints and returns strictly privacy-safe Student response', async () => {
    const { dbPool, queries } = makeDuplicateMockDb();
    const res = await DuplicateDetectionService.detectForDraft(
      {
        title: 'Projector flickering in Lab 3',
        description: 'Ceiling projector in Block A Lab 3 keeps shutting off.',
        category_id: 1,
        department_id: 10,
        location: 'Block A Lab 3'
      },
      { id: 99, role: 'Student' },
      dbPool
    );

    assert.equal(res.outcome, 'candidates_found');
    assert.equal(res.canStillSubmit, true);
    assert.ok(res.candidates.length >= 1);

    // Must NEVER expose another student's ID, complaint_code, title, description, or identity
    const serialized = JSON.stringify(res);
    assert.equal(serialized.includes('CLR-0101'), false);
    assert.equal(serialized.includes('Projector flickering'), false);
    assert.equal(serialized.includes('student_id'), false);
    assert.equal(res.candidates[0].complaint_id, undefined);
    assert.ok(res.candidates[0].match_type === 'likely_duplicate' || res.candidates[0].match_type === 'broadly_related');

    // Bounded query LIMIT 50 enforced
    const scanQuery = queries.find((q) => q.sql.includes('LIMIT ?'));
    assert.equal(scanQuery.params[scanQuery.params.length - 1], 50);
  });

  test('2. Abstains on short/vague input and returns no_candidates for same-category unrelated issues', async () => {
    const { dbPool } = makeDuplicateMockDb();

    const vague = await DuplicateDetectionService.detectForDraft(
      { title: 'Help', description: 'Fix it' },
      { id: 99, role: 'Student' },
      dbPool
    );
    assert.equal(vague.outcome, 'insufficient_information');
    assert.equal(vague.abstained, true);
    assert.equal(vague.canStillSubmit, true);

    const unrelated = await DuplicateDetectionService.detectForDraft(
      {
        title: 'Wi-Fi router antenna missing in hostel',
        description: 'The corridor wireless access point antenna was detached on floor 2.',
        category_id: 1,
        department_id: 10,
        location: 'Hostel Block C'
      },
      { id: 99, role: 'Student' },
      dbPool
    );
    assert.equal(unrelated.outcome, 'no_candidates');
    assert.equal(unrelated.candidates.length, 0);
    assert.equal(unrelated.canStillSubmit, true);
  });

  test('3. Enforces role boundaries (Student ownership, Staff assignment, HOD dept, Admin global)', async () => {
    const { dbPool } = makeDuplicateMockDb();

    // Cross-student access -> 404
    await assert.rejects(
      () => DuplicateDetectionService.detectForComplaint(101, { id: 99, role: 'Student' }, dbPool),
      (err) => err.status === 404
    );

    // Unassigned Staff -> 404
    await assert.rejects(
      () => DuplicateDetectionService.detectForComplaint(101, { id: 5, role: 'Staff', department_id: 10 }, dbPool),
      (err) => err.status === 404
    );

    // Wrong-department HOD -> 404
    await assert.rejects(
      () => DuplicateDetectionService.detectForComplaint(101, { id: 3, role: 'Department Head', department_id: 20 }, dbPool),
      (err) => err.status === 404
    );

    // Same-dept HOD sees CSE candidate 102, NOT ECE complaint 103
    const hodRes = await DuplicateDetectionService.detectForComplaint(
      101,
      { id: 2, role: 'Department Head', department_id: 10 },
      dbPool
    );
    assert.equal(hodRes.outcome, 'candidates_found');
    assert.equal(hodRes.candidates[0].complaint_code, 'CLR-0102');
    assert.equal(hodRes.candidates.some((c) => c.complaint_code === 'CLR-0103'), false);

    // Admin sees candidates
    const adminRes = await DuplicateDetectionService.detectForComplaint(
      101,
      { id: 1, role: 'Administrator', department_id: null },
      dbPool
    );
    assert.equal(adminRes.outcome, 'candidates_found');
  });

  test('4. Human duplicate review records decision in duplicate_reviews without mutating complaint status', async () => {
    const { complaints, reviews, queries, dbPool } = makeDuplicateMockDb();

    // Student & Staff cannot record duplicate reviews
    await assert.rejects(
      () =>
        DuplicateDetectionService.recordDuplicateReview(
          101,
          { potential_duplicate_id: 102, decision: 'confirmed_duplicate' },
          { id: 6, role: 'Student' },
          null,
          dbPool
        ),
      (err) => err.status === 403
    );

    // Self-duplicate rejected
    await assert.rejects(
      () =>
        DuplicateDetectionService.recordDuplicateReview(
          101,
          { potential_duplicate_id: 101, decision: 'confirmed_duplicate' },
          { id: 2, role: 'Department Head', department_id: 10 },
          null,
          dbPool
        ),
      (err) => err.status === 400
    );

    // HOD records review
    const rev = await DuplicateDetectionService.recordDuplicateReview(
      101,
      { potential_duplicate_id: 102, decision: 'confirmed_duplicate', review_notes: 'Same Lab 3 projector' },
      { id: 2, role: 'Department Head', department_id: 10 },
      '127.0.0.1',
      dbPool
    );
    assert.equal(rev.review_status, 'confirmed_duplicate');
    assert.equal(rev.reviewed_by, 2);
    assert.equal(reviews.length, 1);

    // Complaint statuses remain untouched (no UPDATE complaints)
    assert.equal(complaints[0].status, 'in_progress');
    assert.equal(complaints[1].status, 'submitted');
    assert.equal(queries.some((q) => q.sql.includes('UPDATE complaints')), false);
  });

  test('5. HTTP /api/complaints/detect-related enforces authentication', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task65_dup_http_secret_32_chars!';
    pool.query = async () => [[{ id: 6, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 10 }]];

    const app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${server.address().port}/api/complaints/detect-related`;

    try {
      assert.equal((await fetch(url, { method: 'POST' })).status, 401);
      const token = signToken({ userId: 6, roleName: 'Student' });
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ title: 'Help', description: 'Short' })
      });
      assert.equal(res.status, 200);
      const json = await res.json();
      assert.equal(json.data.outcome, 'insufficient_information');
    } finally {
      await new Promise((r) => server.close(r));
      process.env.JWT_SECRET = origSecret;
      pool.query = origQuery;
    }
  });
});
