import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const isolatedUploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crl-res-service-'));
process.env.RESOLUTION_UPLOAD_DIR = isolatedUploadDir;

const { ResolutionService } = await import('../src/services/resolution.service.js');
const { RESOLUTION_UPLOAD_DIR, detectVerifiedMimeType } = await import('../src/middleware/upload.js');
const { ComplaintService } = await import('../src/services/complaint.service.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Helper to create test files
function createTestDiskFile(filename, content) {
  const filePath = path.join(RESOLUTION_UPLOAD_DIR, filename);
  fs.writeFileSync(filePath, content);
  return {
    fieldname: 'evidence',
    originalname: filename,
    encoding: '7bit',
    mimetype: 'application/octet-stream',
    filename,
    size: content.length,
    path: filePath
  };
}

// Valid magic buffers
const VALID_PNG_BUFFER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
const VALID_JPEG_BUFFER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x01, 0x00, 0x60]);
const VALID_WEBP_BUFFER = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x14, 0x00, 0x00, 0x00]),
  Buffer.from('WEBPVP8 ')
]);
const VALID_PDF_BUFFER = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
const FAKE_MIME_BUFFER = Buffer.from('malicious shell script disguised as image');

describe('Task 8.2A — Resolution Submission & Secure Evidence Upload (Unit & Service Tests)', () => {
  const staffUser = { id: 10, role: 'Staff', department_id: 2 };
  const otherStaffUser = { id: 11, role: 'Staff', department_id: 2 };
  const studentUser = { id: 50, role: 'Student', department_id: 2 };

  const validDescription = 'Successfully replaced broken condenser valve and refilled refrigerant R-410A. Normal operating temperature achieved.';

  // Helper to create mock DB
  function createMockDb({
    complaints = [],
    commitments = [],
    resolutions = [],
    insertResolutionId = 201,
    insertAttachmentId = 501,
    failOnQuery = null
  } = {}) {
    let txBegun = false;
    let txCommitted = false;
    let txRolledBack = false;
    const executedQueries = [];

    const mockConnection = {
      beginTransaction: async () => {
        txBegun = true;
      },
      commit: async () => {
        txCommitted = true;
      },
      rollback: async () => {
        txRolledBack = true;
      },
      release: () => {},
      query: async (sql, params) => {
        executedQueries.push({ sql, params });

        if (failOnQuery && sql.includes(failOnQuery)) {
          throw new Error(`Simulated database failure on: ${failOnQuery}`);
        }

        if (sql.includes('FROM complaints c') && sql.includes('FOR UPDATE')) {
          return [complaints];
        }
        if (sql.includes('FROM commitments') && sql.includes('FOR UPDATE')) {
          return [commitments];
        }
        if (sql.includes('FROM resolutions') && sql.includes('FOR UPDATE')) {
          return [resolutions];
        }
        if (sql.includes('INSERT INTO resolutions')) {
          return [{ insertId: insertResolutionId }];
        }
        if (sql.includes('INSERT INTO attachments')) {
          return [{ insertId: insertAttachmentId++ }];
        }
        if (sql.includes('UPDATE complaints')) {
          return [{ affectedRows: 1 }];
        }
        if (sql.includes('INSERT INTO complaint_status_history')) {
          return [{ insertId: 701 }];
        }
        if (sql.includes('INSERT INTO audit_logs')) {
          return [{ insertId: 801 }];
        }
        return [[]];
      }
    };

    const mockPool = {
      getConnection: async () => mockConnection,
      query: async (sql, params) => mockConnection.query(sql, params)
    };

    return {
      mockPool,
      mockConnection,
      executedQueries,
      getTxState: () => ({ txBegun, txCommitted, txRolledBack })
    };
  }

  describe('1. Role & Access Authorization', () => {
    test('rejects non-staff user (Student) from submitting resolutions with 403', async () => {
      const file = createTestDiskFile('test-student.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb();

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [file],
            studentUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('Only registered Staff members')
      );

      // Verify file was cleaned up
      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects staff member not actively assigned to complaint with 403', async () => {
      const complaintAssignedToOther = {
        id: 1,
        student_id: 50,
        department_id: 2,
        status: 'in_progress',
        current_assigned_to: 99 // Assigned to staff 99, not 10
      };
      const file = createTestDiskFile('test-unassigned.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaintAssignedToOther] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('actively assigned to them')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects historical staff when current_assigned_to is NULL with 403', async () => {
      const unassignedComplaint = {
        id: 1,
        student_id: 50,
        department_id: 2,
        status: 'in_progress',
        current_assigned_to: null
      };
      const file = createTestDiskFile('test-historical.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [unassignedComplaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('actively assigned to them')
      );

      assert.equal(fs.existsSync(file.path), false);
    });
  });

  describe('2. Complaint State & Lifecycle Validation', () => {
    test('rejects submitting resolution for closed or rejected complaint with 400', async () => {
      const closedComplaint = {
        id: 1,
        student_id: 50,
        department_id: 2,
        status: 'closed',
        current_assigned_to: 10
      };
      const file = createTestDiskFile('test-closed.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [closedComplaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Cannot submit resolution for a complaint in \'closed\' status')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects duplicate submitted resolution when one is already pending verification with 409 Conflict', async () => {
      const activeComplaint = {
        id: 1,
        student_id: 50,
        department_id: 2,
        status: 'in_progress',
        current_assigned_to: 10
      };
      const existingPendingResolution = [{ id: 99, complaint_id: 1, status: 'submitted' }];
      const file = createTestDiskFile('test-dup.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({
        complaints: [activeComplaint],
        resolutions: existingPendingResolution
      });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 409 && err.message.includes('already submitted and awaiting student verification')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('direct status transition to awaiting_verification via PATCH /status is strictly prohibited (Task 7)', async () => {
      const mockPool = {
        query: async () => [[{ id: 1, status: 'in_progress', department_id: 2, current_assigned_to: 10 }]]
      };

      await assert.rejects(
        async () =>
          ComplaintService.updateComplaintStatus(
            1,
            { status: 'awaiting_verification' },
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) =>
          err.status === 400 &&
          err.message.includes('Direct transition to \'awaiting_verification\' is prohibited')
      );
    });
  });

  describe('3. Commitment Relationship Validation', () => {
    test('rejects commitment from another complaint with 400 Bad Request', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitmentFromOtherCmp = { id: 88, complaint_id: 99, responsible_user_id: 10, status: 'active' };
      const file = createTestDiskFile('test-wrong-comm.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaint], commitments: [commitmentFromOtherCmp] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription, commitment_id: 88 },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('does not belong to this complaint')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects commitment assigned to another staff member with 403 Forbidden', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitmentOtherStaff = { id: 88, complaint_id: 1, responsible_user_id: 99, status: 'active' };
      const file = createTestDiskFile('test-other-staff-comm.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaint], commitments: [commitmentOtherStaff] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription, commitment_id: 88 },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 403 && err.message.includes('not the responsible owner')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('does NOT automatically mark commitment fulfilled upon resolution submission', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitment = { id: 88, complaint_id: 1, responsible_user_id: 10, status: 'active' };
      const file = createTestDiskFile('test-comm-unfulfilled.png', VALID_PNG_BUFFER);
      const { mockPool, executedQueries } = createMockDb({ complaints: [complaint], commitments: [commitment] });

      const result = await ResolutionService.submitResolution(
        1,
        { resolution_description: validDescription, commitment_id: 88 },
        [file],
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(result.commitment_id, 88);
      // Confirm no UPDATE commitments SET status = 'fulfilled' was executed
      const commUpdate = executedQueries.find((q) => q.sql.includes('UPDATE commitments'));
      assert.equal(commUpdate, undefined, 'Commitment must NOT be automatically updated or fulfilled');

      assert.equal(fs.existsSync(file.path), true);
      fs.unlinkSync(file.path);
    });

    test('rejects fulfilled commitment with 400 Bad Request (Test 9)', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitment = { id: 88, complaint_id: 1, responsible_user_id: 10, status: 'fulfilled' };
      const file = createTestDiskFile('test-fulfilled-comm.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaint], commitments: [commitment] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription, commitment_id: 88 },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Only active commitments can be linked')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects cancelled commitment with 400 Bad Request (Test 10)', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitment = { id: 88, complaint_id: 1, responsible_user_id: 10, status: 'cancelled' };
      const file = createTestDiskFile('test-cancelled-comm.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaint], commitments: [commitment] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription, commitment_id: 88 },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Only active commitments can be linked')
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects overdue commitment with 400 Bad Request (Test 11)', async () => {
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const commitment = { id: 88, complaint_id: 1, responsible_user_id: 10, status: 'overdue' };
      const file = createTestDiskFile('test-overdue-comm.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb({ complaints: [complaint], commitments: [commitment] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription, commitment_id: 88 },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Only active commitments can be linked')
      );

      assert.equal(fs.existsSync(file.path), false);
    });
  });

  describe('4. File Content & Magic Byte Signature Security', () => {
    test('accepts valid PNG, JPEG, WebP, and PDF file buffers', async () => {
      const fPng = createTestDiskFile('valid.png', VALID_PNG_BUFFER);
      const fJpg = createTestDiskFile('valid.jpg', VALID_JPEG_BUFFER);
      const fWebp = createTestDiskFile('valid.webp', VALID_WEBP_BUFFER);
      const fPdf = createTestDiskFile('valid.pdf', VALID_PDF_BUFFER);

      assert.equal(await detectVerifiedMimeType(fPng.path), 'image/png');
      assert.equal(await detectVerifiedMimeType(fJpg.path), 'image/jpeg');
      assert.equal(await detectVerifiedMimeType(fWebp.path), 'image/webp');
      assert.equal(await detectVerifiedMimeType(fPdf.path), 'application/pdf');

      fs.unlinkSync(fPng.path);
      fs.unlinkSync(fJpg.path);
      fs.unlinkSync(fWebp.path);
      fs.unlinkSync(fPdf.path);
    });

    test('accepts valid JPEG, PNG, WebP, and PDF file buffers with canonical extension mapping (Test 6)', async () => {
      const fileJpg = createTestDiskFile('photo.jpeg', VALID_JPEG_BUFFER);
      const filePng = createTestDiskFile('diagram.png', VALID_PNG_BUFFER);
      const fileWebp = createTestDiskFile('graphic.webp', VALID_WEBP_BUFFER);
      const filePdf = createTestDiskFile('report.pdf', VALID_PDF_BUFFER);

      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool, executedQueries } = createMockDb({ complaints: [complaint] });

      const res = await ResolutionService.submitResolution(
        1,
        { resolution_description: validDescription },
        [fileJpg, filePng, fileWebp, filePdf],
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(res.evidence.length, 4);
      assert.equal(res.evidence[0].mime_type, 'image/jpeg');
      assert.ok(res.evidence[0].stored_filename.endsWith('.jpg'));
      assert.equal(res.evidence[1].mime_type, 'image/png');
      assert.ok(res.evidence[1].stored_filename.endsWith('.png'));
      assert.equal(res.evidence[2].mime_type, 'image/webp');
      assert.ok(res.evidence[2].stored_filename.endsWith('.webp'));
      assert.equal(res.evidence[3].mime_type, 'application/pdf');
      assert.ok(res.evidence[3].stored_filename.endsWith('.pdf'));

      // Clean up final files on disk
      [fileJpg, filePng, fileWebp, filePdf].forEach((f) => {
        if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
      });
    });

    test('rejects signature and extension mismatch (e.g. JPEG bytes with .png extension) with 400 (Test 7)', async () => {
      const mismatchFile = createTestDiskFile('fake-png.png', VALID_JPEG_BUFFER);
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool } = createMockDb({ complaints: [complaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [mismatchFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('does not match detected file signature')
      );

      assert.equal(fs.existsSync(mismatchFile.path), false);
    });

    test('rejects signature and extension mismatch (e.g. PNG bytes with .jpg extension) with 400 (Test 7b)', async () => {
      const mismatchFile = createTestDiskFile('fake-jpg.jpg', VALID_PNG_BUFFER);
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool } = createMockDb({ complaints: [complaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [mismatchFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('does not match detected file signature')
      );

      assert.equal(fs.existsSync(mismatchFile.path), false);
    });

    test('rejects fake MIME type with invalid magic bytes (e.g. script renamed to .png) with 400', async () => {
      const fakeFile = createTestDiskFile('fake-image.png', FAKE_MIME_BUFFER);
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool } = createMockDb({ complaints: [complaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [fakeFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('File signature does not match')
      );

      // Verify purged from disk immediately
      assert.equal(fs.existsSync(fakeFile.path), false);
    });

    test('rejects resolution description shorter than 20 characters', async () => {
      const file = createTestDiskFile('short-desc.png', VALID_PNG_BUFFER);
      const { mockPool } = createMockDb();

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: 'Too short' },
            [file],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.name === 'ZodError'
      );

      assert.equal(fs.existsSync(file.path), false);
    });

    test('rejects more than 5 evidence files with 400 Bad Request', async () => {
      const files = [
        createTestDiskFile('f1.png', VALID_PNG_BUFFER),
        createTestDiskFile('f2.png', VALID_PNG_BUFFER),
        createTestDiskFile('f3.png', VALID_PNG_BUFFER),
        createTestDiskFile('f4.png', VALID_PNG_BUFFER),
        createTestDiskFile('f5.png', VALID_PNG_BUFFER),
        createTestDiskFile('f6.png', VALID_PNG_BUFFER)
      ];
      const { mockPool } = createMockDb();

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            files,
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('Maximum 5 evidence files')
      );

      // All 6 files must be safely purged
      files.forEach((f) => assert.equal(fs.existsSync(f.path), false));
    });

    test('sanitizes Windows-style (..\\test.png) and Unix-style (../../test.png) traversal (Test 8)', async () => {
      const unixTraversalFile = createTestDiskFile('unix-traversal.png', VALID_PNG_BUFFER);
      unixTraversalFile.originalname = '../../etc/passwd.png';

      const winTraversalFile = createTestDiskFile('win-traversal.png', VALID_PNG_BUFFER);
      winTraversalFile.originalname = '..\\..\\windows\\system32\\drivers.png';

      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool, executedQueries } = createMockDb({ complaints: [complaint] });

      const res = await ResolutionService.submitResolution(
        1,
        { resolution_description: validDescription },
        [unixTraversalFile, winTraversalFile],
        staffUser,
        '127.0.0.1',
        mockPool
      );

      assert.equal(res.evidence[0].original_filename, 'passwd.png');
      assert.equal(res.evidence[1].original_filename, 'drivers.png');

      const insertQueries = executedQueries.filter((q) => q.sql.includes('INSERT INTO attachments'));
      assert.equal(insertQueries[0].params[2], 'passwd.png');
      assert.equal(insertQueries[1].params[2], 'drivers.png');
      assert.ok(!insertQueries[0].params[6].includes('..'));
      assert.ok(!insertQueries[1].params[6].includes('..'));

      if (fs.existsSync(unixTraversalFile.path)) fs.unlinkSync(unixTraversalFile.path);
      if (fs.existsSync(winTraversalFile.path)) fs.unlinkSync(winTraversalFile.path);
    });

    test('rejects original filename containing control characters with 400 Bad Request', async () => {
      const ctrlFile = createTestDiskFile('ctrl.png', VALID_PNG_BUFFER);
      ctrlFile.originalname = 'photo\x00evil.png';
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool } = createMockDb({ complaints: [complaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [ctrlFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('control characters')
      );

      assert.equal(fs.existsSync(ctrlFile.path), false);
    });

    test('rejects original filename exceeding 255 characters with 400 Bad Request', async () => {
      const longName = `${'a'.repeat(252)}.png`;
      const longFile = createTestDiskFile('long.png', VALID_PNG_BUFFER);
      longFile.originalname = `${'a'.repeat(260)}.png`;
      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool } = createMockDb({ complaints: [complaint] });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [longFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        (err) => err.status === 400 && err.message.includes('exceeds maximum allowed length of 255')
      );

      assert.equal(fs.existsSync(longFile.path), false);
    });
  });

  describe('5. Atomic Rollback & File Protection', () => {
    test('existing files remain untouched after failed submission rollback (Test 13)', async () => {
      // Pre-existing files in the upload directory
      const existingFile1 = createTestDiskFile('existing-safe-1.png', VALID_PNG_BUFFER);
      const existingFile2 = createTestDiskFile('existing-safe-2.pdf', VALID_PDF_BUFFER);

      // New file submitted with a failing request
      const failingFile = createTestDiskFile('failing-submission.png', VALID_PNG_BUFFER);

      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool, getTxState } = createMockDb({
        complaints: [complaint],
        failOnQuery: 'INSERT INTO resolutions' // Simulates DB failure
      });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [failingFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        /Simulated database failure/
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);

      // Failed submission file must be removed
      assert.equal(fs.existsSync(failingFile.path), false);
      // Existing files must remain untouched
      assert.equal(fs.existsSync(existingFile1.path), true);
      assert.equal(fs.existsSync(existingFile2.path), true);

      fs.unlinkSync(existingFile1.path);
      fs.unlinkSync(existingFile2.path);
    });

    test('database write failure rolls back transaction and removes ONLY newly created files', async () => {
      // Pre-existing file on disk (must NOT be deleted)
      const existingFile = createTestDiskFile('pre-existing-file.png', VALID_PNG_BUFFER);
      const newFile = createTestDiskFile('new-file-to-rollback.png', VALID_PNG_BUFFER);

      const complaint = { id: 1, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool, getTxState } = createMockDb({
        complaints: [complaint],
        failOnQuery: 'INSERT INTO attachments' // Simulates DB failure
      });

      await assert.rejects(
        async () =>
          ResolutionService.submitResolution(
            1,
            { resolution_description: validDescription },
            [newFile],
            staffUser,
            '127.0.0.1',
            mockPool
          ),
        /Simulated database failure/
      );

      const tx = getTxState();
      assert.equal(tx.txRolledBack, true);

      // Newly uploaded file is cleaned up
      assert.equal(fs.existsSync(newFile.path), false);
      // Pre-existing file remains completely intact
      assert.equal(fs.existsSync(existingFile.path), true);

      fs.unlinkSync(existingFile.path);
    });
  });

  describe('6. Successful Workflow & Audit Logging Verification', () => {
    test('successfully submits resolution: updates complaint status, writes status history, and logs audit events', async () => {
      const file1 = createTestDiskFile('resolution-proof-1.jpg', VALID_JPEG_BUFFER);
      const file2 = createTestDiskFile('resolution-doc.pdf', VALID_PDF_BUFFER);

      const complaint = { id: 42, student_id: 50, department_id: 2, status: 'in_progress', current_assigned_to: 10 };
      const { mockPool, executedQueries, getTxState } = createMockDb({
        complaints: [complaint],
        insertResolutionId: 301
      });

      const result = await ResolutionService.submitResolution(
        42,
        { resolution_description: validDescription },
        [file1, file2],
        staffUser,
        '192.168.1.100',
        mockPool
      );

      assert.equal(result.id, 301);
      assert.equal(result.complaint_id, 42);
      assert.equal(result.status, 'submitted');
      assert.equal(result.complaint_status, 'awaiting_verification');
      assert.equal(result.evidence.length, 2);

      const tx = getTxState();
      assert.equal(tx.txBegun, true);
      assert.equal(tx.txCommitted, true);

      // Verify Complaint UPDATE
      const complaintUpdate = executedQueries.find((q) => q.sql.includes('UPDATE complaints'));
      assert.ok(complaintUpdate.sql.includes("status = 'awaiting_verification'"));

      // Verify Status History
      const historyInsert = executedQueries.find((q) => q.sql.includes('INSERT INTO complaint_status_history'));
      assert.equal(historyInsert.params[0], 42);
      assert.equal(historyInsert.params[1], 'in_progress');
      assert.equal(historyInsert.params[2], 10);

      // Verify Audit Logs: 1 resolution_submitted + 2 resolution_evidence_uploaded
      const auditQueries = executedQueries.filter((q) => q.sql.includes('INSERT INTO audit_logs'));
      assert.equal(auditQueries.length, 3);

      const resAudit = auditQueries.find((q) => q.params[3] === 'resolution_submitted');
      assert.equal(resAudit.params[0], 10); // actorUserId
      assert.equal(resAudit.params[1], 'resolution');
      assert.equal(resAudit.params[2], 301);

      const attAudits = auditQueries.filter((q) => q.params[3] === 'resolution_evidence_uploaded');
      assert.equal(attAudits.length, 2);

      // Clean up test files
      fs.unlinkSync(file1.path);
      fs.unlinkSync(file2.path);
    });
  });

  after(() => {
    delete process.env.RESOLUTION_UPLOAD_DIR;
    fs.rmSync(isolatedUploadDir, { recursive: true, force: true });
  });
});
