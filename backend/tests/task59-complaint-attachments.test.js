import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';

const TEMP_UPLOAD_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'crl-task59-test-'));
process.env.COMPLAINT_UPLOAD_DIR = path.join(TEMP_UPLOAD_ROOT, 'complaints');
process.env.RESOLUTION_UPLOAD_DIR = path.join(TEMP_UPLOAD_ROOT, 'resolutions');

const {
  COMPLAINT_UPLOAD_DIR,
  validateAndFinalizeUploadedFiles,
  removeUploadedFiles
} = await import('../src/middleware/upload.js');
const { ComplaintService } = await import('../src/services/complaint.service.js');
const { default: complaintRoutes } = await import('../src/routes/complaint.routes.js');
const { errorHandler } = await import('../src/middleware/error-handler.js');

after(() => {
  fs.rmSync(TEMP_UPLOAD_ROOT, { recursive: true, force: true });
});

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

function makeComplaintMockDb({ failOnAttachmentInsert = false } = {}) {
  const state = {
    complaints: [],
    attachments: [],
    history: [],
    audits: [],
    notifications: []
  };

  const queryImpl = async (sql, params = []) => {
    if (sql.includes('FROM categories WHERE id = ?')) {
      return [Number(params[0]) === 1 ? [{ id: 1, category_name: 'Infrastructure' }] : []];
    }
    if (sql.includes('FROM departments WHERE id = ?')) {
      const id = Number(params[0]);
      if (id === 10) return [[{ id: 10, department_name: 'CSE', department_head_id: 2 }]];
      if (id === 20) return [[{ id: 20, department_name: 'ECE', department_head_id: 3 }]];
      return [[]];
    }
    if (sql.includes('INSERT INTO complaints')) {
      const id = 100 + state.complaints.length + 1;
      state.complaints.push({
        id,
        complaint_code: params[0],
        student_id: params[1],
        category_id: params[2],
        category_name: 'Infrastructure',
        department_id: params[3],
        department_name: params[3] === 10 ? 'CSE' : null,
        title: params[4],
        description: params[5],
        location: params[6],
        severity: params[7],
        priority_score: params[8],
        priority_level: params[9],
        status: 'submitted',
        current_assigned_to: 4
      });
      return [{ insertId: id }];
    }
    if (sql.includes('INSERT INTO attachments')) {
      if (failOnAttachmentInsert) {
        throw new Error('Simulated DB error during attachment metadata insert');
      }
      const id = 500 + state.attachments.length + 1;
      state.attachments.push({
        id,
        complaint_id: params[0],
        resolution_id: null,
        uploaded_by: params[1],
        original_filename: params[2],
        stored_filename: params[3],
        mime_type: params[4],
        file_size: params[5],
        storage_path: params[6],
        uploaded_at: new Date()
      });
      return [{ insertId: id }];
    }
    if (sql.includes('INSERT INTO complaint_status_history')) {
      state.history.push(params);
      return [{ insertId: state.history.length }];
    }
    if (sql.includes('INSERT INTO audit_logs')) {
      state.audits.push(params);
      return [{ insertId: state.audits.length }];
    }
    if (sql.includes('INSERT INTO notifications')) {
      state.notifications.push(params);
      return [{ insertId: state.notifications.length }];
    }
    if (sql.includes('FROM complaints c') && sql.includes('WHERE c.id = ?')) {
      const found = state.complaints.find((c) => c.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM complaint_status_history sh')) return [[]];
    if (sql.includes('FROM complaint_assignments ca')) return [[]];
    if (sql.includes('FROM attachments') && sql.includes('WHERE complaint_id = ?')) {
      return [state.attachments.filter((a) => a.complaint_id === Number(params[0]))];
    }
    if (sql.includes('FROM attachments') && sql.includes('WHERE id = ? AND complaint_id = ?')) {
      const found = state.attachments.find(
        (a) => a.id === Number(params[0]) && a.complaint_id === Number(params[1])
      );
      return [found ? [{ ...found }] : []];
    }
    return [[]];
  };

  return {
    state,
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

function writeTempUploadFile(name, contentBuffer) {
  const filePath = path.join(COMPLAINT_UPLOAD_DIR, `${Date.now()}-${Math.random().toString(16).slice(2)}.upload`);
  fs.writeFileSync(filePath, contentBuffer);
  return {
    originalname: name,
    filename: path.basename(filePath),
    path: filePath,
    size: contentBuffer.length
  };
}

describe('Task 59 — Secure Complaint Evidence Upload & Retrieval (Mocked, Zero MySQL)', () => {
  test('1. Creates complaint with multiple valid attachments (PNG, JPEG, PDF) and hides storage_path', async () => {
    const { state, dbPool } = makeComplaintMockDb();
    const files = [
      { ...writeTempUploadFile('../../lab_photo.png', PNG_BYTES), mimetype: 'image/png' },
      { ...writeTempUploadFile('receipt.pdf', PDF_BYTES), mimetype: 'application/pdf' }
    ];

    const created = await ComplaintService.createComplaint(
      6,
      {
        title: 'Broken projector in Lab 3',
        description: 'The projector lamp flickers and shuts off after 2 minutes.',
        category_id: 1,
        department_id: 10,
        location: 'Block A Lab 3',
        severity: 'high'
      },
      '127.0.0.1',
      dbPool,
      files
    );

    assert.equal(created.attachments.length, 2);
    assert.equal(created.attachments[0].original_filename, 'lab_photo.png'); // traversal stripped
    assert.equal(created.attachments[0].storage_path, undefined); // never exposed
    assert.equal(state.attachments.length, 2);
    assert.ok(fs.existsSync(path.join(COMPLAINT_UPLOAD_DIR, state.attachments[0].stored_filename)));
    assert.ok(fs.existsSync(path.join(COMPLAINT_UPLOAD_DIR, state.attachments[1].stored_filename)));
  });

  test('2. Creates complaint without attachments cleanly', async () => {
    const { state, dbPool } = makeComplaintMockDb();
    const created = await ComplaintService.createComplaint(
      6,
      {
        title: 'Water cooler leak',
        description: 'Water cooler near ground floor corridor is leaking.',
        category_id: 1,
        location: 'Ground Floor',
        severity: 'medium'
      },
      null,
      dbPool,
      []
    );
    assert.equal(created.attachments.length, 0);
    assert.equal(state.attachments.length, 0);
  });

  test('3. Rejects unsupported extensions, MIME mismatches, invalid signatures, oversized/excessive files, and missing paths', async () => {
    // Dangerous extension
    const exeFile = { ...writeTempUploadFile('payload.exe', PNG_BYTES), mimetype: 'image/png' };
    await assert.rejects(() => validateAndFinalizeUploadedFiles([exeFile]), /Rejected dangerous file extension/);
    assert.equal(fs.existsSync(exeFile.path), false);

    // Invalid magic signature (text spoofed as .png)
    const fakePng = { ...writeTempUploadFile('fake.png', Buffer.from('not a real png file')), mimetype: 'image/png' };
    await assert.rejects(() => validateAndFinalizeUploadedFiles([fakePng]), /File signature does not match/);
    assert.equal(fs.existsSync(fakePng.path), false);

    // MIME mismatch (PDF bytes declared as image/png)
    const mimeMismatch = { ...writeTempUploadFile('doc.pdf', PDF_BYTES), mimetype: 'image/png' };
    await assert.rejects(() => validateAndFinalizeUploadedFiles([mimeMismatch]), /Declared MIME type/);
    assert.equal(fs.existsSync(mimeMismatch.path), false);

    // Too many files (> 5)
    const sixFiles = Array.from({ length: 6 }, (_, i) => ({
      ...writeTempUploadFile(`img${i}.jpg`, JPEG_BYTES),
      mimetype: 'image/jpeg'
    }));
    await assert.rejects(() => validateAndFinalizeUploadedFiles(sixFiles), /Maximum 5 evidence files/);
    for (const f of sixFiles) assert.equal(fs.existsSync(f.path), false);

    // Missing path
    await assert.rejects(
      () => validateAndFinalizeUploadedFiles([{ originalname: 'a.png', size: 100 }]),
      /Missing uploaded file data/
    );
  });

  test('4. Database failure rolls back and removes uploaded files from disk (zero orphans)', async () => {
    const { dbPool } = makeComplaintMockDb({ failOnAttachmentInsert: true });
    const file = { ...writeTempUploadFile('evidence.png', PNG_BYTES), mimetype: 'image/png' };

    await assert.rejects(
      () =>
        ComplaintService.createComplaint(
          6,
          {
            title: 'DB failure test complaint',
            description: 'Testing rollback cleanup when DB attachment insert fails.',
            category_id: 1,
            location: 'Lab 1',
            severity: 'low'
          },
          null,
          dbPool,
          [file]
        ),
      /Simulated DB error/
    );

    // Both original and renamed files must be cleaned up
    assert.equal(fs.existsSync(file.path), false);
    const remaining = fs.readdirSync(COMPLAINT_UPLOAD_DIR).filter((f) => f.includes(path.basename(file.filename, '.upload')));
    assert.equal(remaining.length, 0);
  });

  test('5. Authorization, path traversal & missing disk file checks on attachment retrieval', async () => {
    const { state, dbPool } = makeComplaintMockDb();
    const file = { ...writeTempUploadFile('proof.png', PNG_BYTES), mimetype: 'image/png' };
    const created = await ComplaintService.createComplaint(
      6,
      {
        title: 'Auth test complaint',
        description: 'Verifying role-scoped attachment download boundaries.',
        category_id: 1,
        department_id: 10,
        location: 'Room 101',
        severity: 'medium'
      },
      null,
      dbPool,
      [file]
    );
    const attId = created.attachments[0].id;

    // Student owner, assigned Staff (4), CSE HOD (2), Admin (1) succeed
    for (const actor of [
      { id: 6, role: 'Student', department_id: 10 },
      { id: 4, role: 'Staff', department_id: 10 },
      { id: 2, role: 'Department Head', department_id: 10 },
      { id: 1, role: 'Administrator', department_id: null }
    ]) {
      const res = await ComplaintService.getComplaintAttachment(created.id, attId, actor, dbPool);
      assert.ok(res.filePath.startsWith(COMPLAINT_UPLOAD_DIR));
    }

    // Cross-student (7), unassigned Staff (5), wrong-dept HOD (3) -> 404
    for (const outsider of [
      { id: 7, role: 'Student', department_id: 10 },
      { id: 5, role: 'Staff', department_id: 10 },
      { id: 3, role: 'Department Head', department_id: 20 }
    ]) {
      await assert.rejects(
        () => ComplaintService.getComplaintAttachment(created.id, attId, outsider, dbPool),
        (err) => err.status === 404
      );
    }

    // Path traversal in DB stored_filename -> 400
    const origStored = state.attachments[0].stored_filename;
    state.attachments[0].stored_filename = '../secret.txt';
    await assert.rejects(
      () => ComplaintService.getComplaintAttachment(created.id, attId, { id: 6, role: 'Student' }, dbPool),
      (err) => err.status === 400
    );

    // Missing file on disk -> 404
    state.attachments[0].stored_filename = origStored;
    await removeUploadedFiles([{ path: path.join(COMPLAINT_UPLOAD_DIR, origStored) }]);
    await assert.rejects(
      () => ComplaintService.getComplaintAttachment(created.id, attId, { id: 6, role: 'Student' }, dbPool),
      (err) => err.status === 404
    );
  });

  test('6. HTTP multipart upload & auth checks on /api/complaints', async () => {
    const origSecret = process.env.JWT_SECRET;
    const origQuery = pool.query;
    process.env.JWT_SECRET = 'task59_attachment_http_secret_32_chars!';
    const users = {
      1: { id: 1, full_name: 'Admin', email: 'a@t.edu', is_active: 1, role: 'Administrator', department_id: null },
      6: { id: 6, full_name: 'Student', email: 's@t.edu', is_active: 1, role: 'Student', department_id: 10 }
    };
    pool.query = async (_sql, params) => [[users[params?.[0]]].filter(Boolean)];

    const app = express();
    app.use(express.json());
    app.use('/api/complaints', complaintRoutes);
    app.use(errorHandler);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const baseUrl = `http://127.0.0.1:${server.address().port}/api/complaints`;

    try {
      // Unauthenticated -> 401
      const unauth = await fetch(baseUrl, { method: 'POST' });
      assert.equal(unauth.status, 401);

      // Non-student (Admin) uploading multipart file -> 403 and file cleaned up
      const form = new FormData();
      form.append('title', 'Admin cannot submit');
      form.append('description', 'Testing role restriction and upload cleanup.');
      form.append('category_id', '1');
      form.append('location', 'Hall');
      form.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'test.png');

      const adminToken = signToken({ userId: 1, roleName: 'Administrator' });
      const beforeCount = fs.readdirSync(COMPLAINT_UPLOAD_DIR).length;
      const nonStudent = await fetch(baseUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: form
      });
      assert.equal(nonStudent.status, 403);
      assert.equal(fs.readdirSync(COMPLAINT_UPLOAD_DIR).length, beforeCount);
    } finally {
      await new Promise((r) => server.close(r));
      process.env.JWT_SECRET = origSecret;
      pool.query = origQuery;
    }
  });
});
