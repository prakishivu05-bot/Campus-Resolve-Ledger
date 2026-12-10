import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import express from 'express';
import { signToken } from '../src/utils/jwt.js';
import pool from '../src/config/database.js';
import { errorHandler } from '../src/middleware/error-handler.js';

const TEMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'crl-task61-test-'));
process.env.COMPLAINT_UPLOAD_DIR = path.join(TEMP_ROOT, 'complaints');
process.env.RESOLUTION_UPLOAD_DIR = path.join(TEMP_ROOT, 'resolutions');

const { RESOLUTION_UPLOAD_DIR, removeUploadedFiles } = await import('../src/middleware/upload.js');
const { LifecycleOrchestratorService } = await import('../src/services/lifecycle-orchestrator.service.js');
const { createLifecycleV2Router } = await import('../src/routes/lifecycle-v2.routes.js');
const { ResolutionService } = await import('../src/services/resolution.service.js');

after(() => {
  fs.rmSync(TEMP_ROOT, { recursive: true, force: true });
});

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');

function makeMockDb({ failOnAttachmentInsert = false } = {}) {
  const state = {
    complaint: { id: 300, student_id: 6, department_id: 10, status: 'in_progress', current_assigned_to: 4 },
    resolutions: [],
    attachments: [],
    verifications: [],
    history: [],
    audits: []
  };

  const queryImpl = async (sql, params = []) => {
    if (sql.includes('FROM complaints c') || sql.includes('FROM complaints WHERE id = ?')) {
      return [Number(params[0]) === state.complaint.id ? [{ ...state.complaint }] : []];
    }
    if (sql.includes('FROM users u JOIN roles r')) {
      const uid = Number(params[0]);
      if (uid === 4) return [[{ id: 4, department_id: 10, role_name: 'Staff' }]];
      return [[]];
    }
    if (sql.includes('INSERT INTO complaint_assignments')) {
      state.complaint.current_assigned_to = Number(params[1]);
      return [{ insertId: 1 }];
    }
    if (sql.includes('UPDATE complaints')) {
      state.complaint.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('COALESCE(MAX(cycle_number), 0)')) {
      return [[{ max_cycle: state.resolutions.reduce((m, r) => Math.max(m, r.cycle_number), 0) }]];
    }
    if (sql.includes('INSERT INTO resolutions')) {
      const id = 800 + state.resolutions.length + 1;
      state.resolutions.push({
        id,
        complaint_id: Number(params[0]),
        cycle_number: Number(params[1]),
        submitted_by: Number(params[3]),
        status: 'submitted'
      });
      return [{ insertId: id }];
    }
    if (sql.includes('INSERT INTO attachments')) {
      if (failOnAttachmentInsert) {
        throw new Error('Simulated DB attachment insert failure');
      }
      const id = 900 + state.attachments.length + 1;
      state.attachments.push({
        id,
        complaint_id: null, // explicitly NULL per VALUES (NULL, ?, ...)
        resolution_id: Number(params[0]),
        uploaded_by: Number(params[1]),
        original_filename: params[2],
        stored_filename: params[3],
        mime_type: params[4],
        file_size: params[5],
        storage_path: params[6]
      });
      return [{ insertId: id }];
    }
    if (sql.includes('FROM resolutions WHERE id = ?')) {
      const found = state.resolutions.find((r) => r.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('SELECT id, complaint_id FROM resolutions WHERE id = ?')) {
      const found = state.resolutions.find((r) => r.id === Number(params[0]));
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('FROM resolutions WHERE complaint_id = ?')) return [[...state.resolutions].reverse()];
    if (sql.includes('FROM resolution_verifications WHERE resolution_id = ?')) {
      return [state.verifications.filter((v) => v.resolution_id === Number(params[0]))];
    }
    if (sql.includes('INSERT INTO resolution_verifications')) {
      state.verifications.push({
        resolution_id: Number(params[0]),
        verified_by: Number(params[1]),
        verifier_role: params[2],
        is_legacy: false,
        verification_status: params[3]
      });
      return [{ insertId: state.verifications.length }];
    }
    if (sql.includes('UPDATE resolutions SET status = ?')) {
      const found = state.resolutions.find((r) => r.id === Number(params[1]));
      if (found) found.status = params[0];
      return [{ affectedRows: 1 }];
    }
    if (sql.includes('SELECT id, resolution_id, original_filename')) {
      const found = state.attachments.find(
        (a) => a.id === Number(params[0]) && a.resolution_id === Number(params[1])
      );
      return [found ? [{ ...found }] : []];
    }
    if (sql.includes('SELECT c.id, c.student_id, c.department_id')) {
      return [Number(params[0]) === state.complaint.id ? [{ ...state.complaint }] : []];
    }
    if (sql.includes('INSERT INTO complaint_status_history')) { state.history.push(params); return [{ insertId: 1 }]; }
    if (sql.includes('INSERT INTO audit_logs')) { state.audits.push(params); return [{ insertId: 1 }]; }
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

async function withServer(orchestrator, fn) {
  const origSecret = process.env.JWT_SECRET;
  const origQuery = pool.query;
  process.env.JWT_SECRET = 'task61_resolution_upload_secret_32!';

  const users = {
    1: { id: 1, full_name: 'Admin', email: 'a@t.edu', is_active: 1, role: 'Administrator', department_id: null },
    2: { id: 2, full_name: 'HOD CSE', email: 'h@t.edu', is_active: 1, role: 'Department Head', department_id: 10 },
    3: { id: 3, full_name: 'HOD ECE', email: 'he@t.edu', is_active: 1, role: 'Department Head', department_id: 20 },
    4: { id: 4, full_name: 'Staff Assigned', email: 'st@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
    5: { id: 5, full_name: 'Staff Unassigned', email: 'su@t.edu', is_active: 1, role: 'Staff', department_id: 10 },
    6: { id: 6, full_name: 'Student Owner', email: 's1@t.edu', is_active: 1, role: 'Student', department_id: 10 },
    7: { id: 7, full_name: 'Student Other', email: 's2@t.edu', is_active: 1, role: 'Student', department_id: 10 }
  };
  pool.query = async (_sql, params) => [[users[params?.[0]]].filter(Boolean)];

  const app = express();
  app.use(express.json());
  app.use('/api/lifecycle', createLifecycleV2Router({ orchestrator }));
  app.use(errorHandler);

  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/lifecycle`;

  const call = async (urlPath, userId, formOrJson) => {
    const token = signToken({ userId, roleName: users[userId].role });
    const isForm = formOrJson instanceof FormData;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method: 'POST',
      headers: isForm
        ? { Authorization: `Bearer ${token}` }
        : { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: isForm ? formOrJson : JSON.stringify(formOrJson)
    });
    return { status: res.status, json: await res.json() };
  };

  try {
    await fn(call);
  } finally {
    await new Promise((r) => server.close(r));
    process.env.JWT_SECRET = origSecret;
    pool.query = origQuery;
  }
}

describe('Task 61 & 62 — Resolution Evidence Upload, Lifecycle Preservation & Security Audit', () => {
  test('1. Valid multi-file resolution upload persists resolution_id, NULL complaint_id, uploaded_by, and hides storage_path', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withServer(orchestrator, async (call) => {
      const fd = new FormData();
      fd.append('resolution_description', 'Replaced projector lamp and tested HDMI port.');
      fd.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'after_fix.png');
      fd.append('evidence', new Blob([PDF_BYTES], { type: 'application/pdf' }), 'report.pdf');

      const res = await call('/complaints/300/resolutions', 4, fd);
      assert.equal(res.status, 201);
      assert.equal(res.json.data.attachments.length, 2);
      assert.equal(res.json.data.attachments[0].storage_path, undefined);

      assert.equal(state.attachments.length, 2);
      assert.equal(state.attachments[0].complaint_id, null);
      assert.equal(state.attachments[0].resolution_id, res.json.data.resolutionId);
      assert.equal(state.attachments[0].uploaded_by, 4);
      assert.ok(fs.existsSync(path.join(RESOLUTION_UPLOAD_DIR, state.attachments[0].stored_filename)));
    });
  });

  test('2. Resolution submission without evidence succeeds with 0 attachments', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withServer(orchestrator, async (call) => {
      const res = await call('/complaints/300/resolutions', 4, {
        resolution_description: 'Adjusted power settings and verified stability.'
      });
      assert.equal(res.status, 201);
      assert.equal(res.json.data.attachments.length, 0);
      assert.equal(state.attachments.length, 0);
    });
  });

  test('3. Rejects Student upload (403), unassigned Staff (403), invalid signature/extension (400), and DB failure with zero orphan files', async () => {
    const { dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withServer(orchestrator, async (call) => {
      const beforeCount = fs.readdirSync(RESOLUTION_UPLOAD_DIR).length;

      // Student upload rejected (403)
      const studFd = new FormData();
      studFd.append('resolution_description', 'Student cannot submit resolution evidence.');
      studFd.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'p.png');
      assert.equal((await call('/complaints/300/resolutions', 6, studFd)).status, 403);

      // Unassigned Staff rejected (403) & file cleaned up
      const unassFd = new FormData();
      unassFd.append('resolution_description', 'Unassigned staff cannot submit resolution.');
      unassFd.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'p.png');
      assert.equal((await call('/complaints/300/resolutions', 5, unassFd)).status, 403);

      // Invalid signature spoofed as PNG (400) & cleaned up
      const badSigFd = new FormData();
      badSigFd.append('resolution_description', 'Spoofed file signature test description.');
      badSigFd.append('evidence', new Blob([Buffer.from('not-png')], { type: 'image/png' }), 'bad.png');
      assert.equal((await call('/complaints/300/resolutions', 4, badSigFd)).status, 400);

      // Excessive file count (> 5) -> 400 & cleaned up
      const manyFd = new FormData();
      manyFd.append('resolution_description', 'Too many files test description.');
      for (let i = 0; i < 6; i++) {
        manyFd.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), `f${i}.png`);
      }
      assert.equal((await call('/complaints/300/resolutions', 4, manyFd)).status, 400);

      assert.equal(fs.readdirSync(RESOLUTION_UPLOAD_DIR).length, beforeCount);
    });

    // DB transaction failure cleanup
    const { dbPool: failPool } = makeMockDb({ failOnAttachmentInsert: true });
    const failOrch = new LifecycleOrchestratorService({ dbPool: failPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });
    await withServer(failOrch, async (call) => {
      const beforeCount = fs.readdirSync(RESOLUTION_UPLOAD_DIR).length;
      const fd = new FormData();
      fd.append('resolution_description', 'Valid description but DB insert fails.');
      fd.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'rollback.png');
      const res = await call('/complaints/300/resolutions', 4, fd);
      assert.equal(res.status, 500);
      assert.equal(fs.readdirSync(RESOLUTION_UPLOAD_DIR).length, beforeCount);
    });
  });

  test('4. Lifecycle preservation across reopening & cross-resolution / role-scoped retrieval boundaries', async () => {
    const { state, dbPool } = makeMockDb();
    const orchestrator = new LifecycleOrchestratorService({ dbPool, env: { LIFECYCLE_V2_ENABLED: 'true' } });

    await withServer(orchestrator, async (call) => {
      // Cycle 1 resolution with evidence
      const fd1 = new FormData();
      fd1.append('resolution_description', 'Cycle 1 repair with photographic evidence.');
      fd1.append('evidence', new Blob([PNG_BYTES], { type: 'image/png' }), 'cycle1.png');
      const c1 = await call('/complaints/300/resolutions', 4, fd1);
      assert.equal(c1.status, 201);
      const res1Id = c1.json.data.resolutionId;
      const att1Id = c1.json.data.attachments[0].id;

      // Student disputes -> reopened (Cycle 1 evidence preserved)
      const disp = await call(`/resolutions/${res1Id}/confirm`, 6, {
        decision: 'disputed',
        remarks: 'Projector still flickers after 5 minutes.'
      });
      assert.equal(disp.status, 200);
      assert.equal(disp.json.data.complaintStatus, 'reopened');

      // Reassign / investigate / Cycle 2 resolution with new evidence
      await call('/complaints/300/assign', 2, { assigned_to: 4 });
      await call('/complaints/300/investigate', 4, { remarks: 'Replacing power board' });
      const fd2 = new FormData();
      fd2.append('resolution_description', 'Cycle 2 power board replacement completed.');
      fd2.append('evidence', new Blob([PDF_BYTES], { type: 'application/pdf' }), 'cycle2.pdf');
      const c2 = await call('/complaints/300/resolutions', 4, fd2);
      assert.equal(c2.status, 201);
      const res2Id = c2.json.data.resolutionId;
      const att2Id = c2.json.data.attachments[0].id;

      // Both Cycle 1 and Cycle 2 attachments remain intact on their respective resolutions
      assert.equal(state.attachments.length, 2);
      assert.equal(state.attachments[0].resolution_id, res1Id);
      assert.equal(state.attachments[1].resolution_id, res2Id);

      // Cross-resolution attachment access rejected (att1Id requested under res2Id -> 404)
      await assert.rejects(
        () => ResolutionService.getEvidenceAttachment(res2Id, att1Id, { id: 6, role: 'Student', department_id: 10 }, dbPool),
        (err) => err.status === 404
      );

      // Authorized roles succeed
      for (const actor of [
        { id: 6, role: 'Student', department_id: 10 },
        { id: 4, role: 'Staff', department_id: 10 },
        { id: 2, role: 'Department Head', department_id: 10 },
        { id: 1, role: 'Administrator', department_id: null }
      ]) {
        const fetched = await ResolutionService.getEvidenceAttachment(res2Id, att2Id, actor, dbPool);
        assert.ok(fetched.filePath.startsWith(RESOLUTION_UPLOAD_DIR));
      }

      // Cross-student & wrong-dept HOD rejected
      for (const outsider of [
        { id: 7, role: 'Student', department_id: 10 },
        { id: 3, role: 'Department Head', department_id: 20 }
      ]) {
        await assert.rejects(
          () => ResolutionService.getEvidenceAttachment(res2Id, att2Id, outsider, dbPool),
          (err) => err.status === 403 || err.status === 404
        );
      }

      // Path traversal in DB stored_filename -> 400
      const origStored = state.attachments[0].stored_filename;
      state.attachments[0].stored_filename = '../escape.png';
      await assert.rejects(
        () => ResolutionService.getEvidenceAttachment(res1Id, att1Id, { id: 6, role: 'Student' }, dbPool),
        (err) => err.status === 400
      );

      // Missing disk file -> 404
      state.attachments[0].stored_filename = origStored;
      await removeUploadedFiles([{ path: path.join(RESOLUTION_UPLOAD_DIR, origStored) }]);
      await assert.rejects(
        () => ResolutionService.getEvidenceAttachment(res1Id, att1Id, { id: 6, role: 'Student' }, dbPool),
        (err) => err.status === 404
      );
    });
  });
});
