import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  resolveDepartmentId,
  buildFacultyRegistrationPayload,
  buildPrivilegedRegistrationPayload
} from '../src/utils/registration-payload.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SAMPLE_DEPARTMENTS = [
  { id: 1, department_code: 'CSE', department_name: 'Computer Science & Engineering' },
  { id: 2, department_code: 'ECE', department_name: 'Electronics & Communication' }
];

test('resolveDepartmentId maps department codes to numeric IDs and rejects unmatched codes', () => {
  assert.equal(resolveDepartmentId('CSE', SAMPLE_DEPARTMENTS), 1);
  assert.equal(resolveDepartmentId('ece', SAMPLE_DEPARTMENTS), 2);
  assert.equal(resolveDepartmentId('2', SAMPLE_DEPARTMENTS), 2);
  assert.equal(resolveDepartmentId('ADMIN', SAMPLE_DEPARTMENTS), null);
  assert.equal(resolveDepartmentId('', SAMPLE_DEPARTMENTS), null);
});

test('buildPrivilegedRegistrationPayload builds strict payloads for Faculty Admin, HOD, and Management', () => {
  for (const role of ['Faculty Admin', 'HOD', 'Management']) {
    const payload = buildPrivilegedRegistrationPayload({
      fullName: `Test ${role}`,
      email: `${role.toLowerCase().replace(/\s+/g, '.')}@campus.edu`,
      phone: '9876543210',
      password: 'Password@123',
      requestedRole: role,
      selectedDepartment: 'CSE',
      departments: SAMPLE_DEPARTMENTS
    });

    assert.equal(payload.requested_role, role);
    assert.equal(payload.phone, '9876543210');
    assert.equal(payload.department_id, 1);
    assert.equal('department_code' in payload, false);
  }

  const noDeptPayload = buildPrivilegedRegistrationPayload({
    fullName: 'Test Management',
    email: 'mgmt@campus.edu',
    phone: '9876543210',
    password: 'Password@123',
    requestedRole: 'Management',
    selectedDepartment: 'ADMIN',
    departments: SAMPLE_DEPARTMENTS
  });
  assert.equal('department_id' in noDeptPayload, false);
  assert.equal('department_code' in noDeptPayload, false);
});

test('buildFacultyRegistrationPayload sends numeric department_id and omits department_code', () => {
  const payload = buildFacultyRegistrationPayload({
    fullName: 'Faculty User',
    email: 'faculty@campus.edu',
    phone: '9876543210',
    password: 'Password@123',
    selectedDepartment: 'ECE',
    departments: SAMPLE_DEPARTMENTS
  });

  assert.equal(payload.department_id, 2);
  assert.equal(payload.phone, '9876543210');
  assert.equal('department_code' in payload, false);
});

test('Register.jsx uses numeric department_id builders and never sends department_code', () => {
  const src = fs.readFileSync(path.resolve(__dirname, '../src/pages/Register.jsx'), 'utf8');
  assert.equal(src.includes('department_code'), false);
  assert.ok(src.includes("api.get('/departments')"));
  assert.ok(src.includes('buildFacultyRegistrationPayload'));
  assert.ok(src.includes('buildPrivilegedRegistrationPayload'));
});

test('UserManagement.jsx & AdminDashboard.jsx implement System Admin Pending Approvals UI with role isolation', () => {
  const umSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/UserManagement.jsx'), 'utf8');
  assert.ok(umSrc.includes('Pending Approvals'));
  assert.ok(umSrc.includes('Applicant Name'));
  assert.ok(umSrc.includes('Registered Email'));
  assert.ok(umSrc.includes('Requested Role'));
  assert.ok(umSrc.includes('Registration Date'));
  assert.ok(umSrc.includes('Approval Status'));
  assert.ok(umSrc.includes('No pending Faculty Admin, HOD, or Management registrations found.'));
  assert.ok(umSrc.includes('minimum 5 characters'));
  assert.ok(umSrc.includes('Applicant Details'));
  assert.equal(umSrc.includes('password_hash'), false);

  const adminSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/AdminDashboard.jsx'), 'utf8');
  assert.ok(adminSrc.includes('Pending Approvals'));
  assert.ok(adminSrc.includes('Pending Privileged Account Approvals'));
  assert.ok(adminSrc.includes('Complaint Lifecycle Overview'));
  assert.ok(adminSrc.includes('A. Complaint Trends'));
  assert.ok(adminSrc.includes('B. Department Comparison'));
  assert.ok(adminSrc.includes('C. Complaint Status Distribution'));
  assert.ok(adminSrc.includes('D. User Role Distribution'));
  assert.ok(adminSrc.includes('Recent System Activity'));
  assert.ok(adminSrc.includes('System Health'));
  assert.ok(adminSrc.includes('Audit Logs'));
  assert.equal(adminSrc.includes("name: 'Assign Complaints'"), false);

  assert.ok(umSrc.includes('Approved Accounts'));
  assert.ok(umSrc.includes('Rejected Accounts'));

  const mgmtSrc = fs.readFileSync(path.resolve(__dirname, '../src/pages/ManagementDashboard.jsx'), 'utf8');
  assert.equal(mgmtSrc.includes('getPendingUserApprovals'), false);
  assert.equal(mgmtSrc.includes('approvePrivilegedUser'), false);
  assert.equal(mgmtSrc.includes('rejectPrivilegedUser'), false);
});
