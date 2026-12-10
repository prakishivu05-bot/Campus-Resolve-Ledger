import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeComplaint } from '../src/utils/complaint-normalizer.js';
import { filterHodPendingQueue, mapHodComplaintRow } from '../src/utils/secondary-tabs-helpers.js';
import { isRoleAllowed } from '../src/utils/auth-roles.js';

test('admin_verified complaint appears in matching-department HOD Pending Verification queue', () => {
  const rawForwarded = {
    id: 501,
    complaint_code: 'CMP-2026-FWD1',
    title: 'Lab AC Not Working',
    status: 'admin_verified',
    department_id: 54,
    department_name: 'Computer Science & Engineering',
    student_name: 'Priya Sharma',
    admin_verification_remarks: 'Verified genuine by Faculty Admin.',
    severity: 'high',
    created_at: '2026-12-07T08:00:00.000Z',
  };

  const normalized = normalizeComplaint(rawForwarded);
  assert.equal(normalized.rawStatus, 'admin_verified');
  // normalizeComplaint maps admin_verified to 'In Progress' for general views;
  // HOD queue must still surface it via rawStatus === 'admin_verified'.
  assert.equal(normalized.status, 'In Progress');

  const hodCseQueue = filterHodPendingQueue([normalized], {
    user: { id: 186, role: 'HOD', department_id: 54, department_name: 'Computer Science & Engineering' },
    hodDepartmentCode: 'CSE',
  });

  assert.equal(hodCseQueue.length, 1);
  assert.equal(hodCseQueue[0].numericId, 501);
  assert.equal(hodCseQueue[0].adminRemarks, 'Verified genuine by Faculty Admin.');
});

test('admin_verified complaint does not appear in another department HOD queue and unassigned does not leak', () => {
  const dept38Complaint = normalizeComplaint({
    id: 502,
    complaint_code: 'CMP-2026-OTHER',
    title: 'Other Dept Issue',
    status: 'admin_verified',
    department_id: 38,
    department_name: 'Audit Dept A',
  });
  const missingDeptComplaint = normalizeComplaint({
    id: 503,
    complaint_code: 'CMP-2026-NONE',
    title: 'Unassigned Issue',
    status: 'admin_verified',
    department_id: null,
    department_name: null,
  });

  const hodCseQueue = filterHodPendingQueue([dept38Complaint, missingDeptComplaint], {
    user: { id: 186, role: 'HOD', department_id: 54, department_name: 'Computer Science & Engineering' },
    hodDepartmentCode: 'CSE',
  });

  assert.equal(hodCseQueue.length, 0);
});

test('other HOD workflow statuses are excluded from Pending Verification queue and mapHodComplaintRow labels admin_verified', () => {
  const statuses = ['submitted', 'clarification_requested', 'hod_verified', 'assigned', 'in_progress', 'resolved', 'rejected'];
  const normalized = statuses.map((status, idx) =>
    normalizeComplaint({
      id: 600 + idx,
      status,
      department_id: 54,
      department_name: 'Computer Science & Engineering',
    })
  );

  const hodQueue = filterHodPendingQueue(normalized, {
    user: { id: 186, role: 'HOD', department_id: 54 },
    hodDepartmentCode: 'CSE',
  });
  assert.equal(hodQueue.length, 0);

  const mapped = mapHodComplaintRow({
    id: 501,
    complaint_code: 'CMP-2026-FWD1',
    status: 'admin_verified',
    department_id: 54,
    department_name: 'Computer Science & Engineering',
  });
  assert.equal(mapped.rawStatus, 'admin_verified');
  assert.equal(mapped.status, 'Pending HOD Verification');
  assert.equal(mapped.department_id, 54);

  assert.equal(isRoleAllowed('HOD', ['HOD']), true);
  assert.equal(isRoleAllowed('Department Head', ['HOD']), true);
  assert.equal(isRoleAllowed('Faculty Admin', ['HOD']), false);
});
