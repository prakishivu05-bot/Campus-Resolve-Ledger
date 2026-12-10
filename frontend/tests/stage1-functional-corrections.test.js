import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const readPage = (name) => fs.readFileSync(path.resolve(__dirname, '../src/pages', name), 'utf8');

test('Stage 1 — FacultyDashboard submits real complaints via addComplaint without local fake data or setComplaints', () => {
  const src = readPage('FacultyDashboard.jsx');
  assert.ok(src.includes('addComplaint'));
  assert.ok(src.includes('await addComplaint(issueData)'));
  assert.ok(src.includes('submittingIssue'));
  assert.equal(src.includes('setComplaints('), false);
  assert.equal(src.includes('sampleReportedIssues'), false);
  assert.equal(src.includes("student: 'Faculty Member'"), false);
  assert.equal(src.includes("submitterId: 'FACULTY'"), false);
});

test('Stage 1 — FacultyAdminDashboard uses valid CRL layout classes, evidence inspection, verification modal, and ResolveAIAssistant', () => {
  const src = readPage('FacultyAdminDashboard.jsx');
  assert.ok(src.includes('admin-dashboard'));
  assert.ok(src.includes('admin-sidebar'));
  assert.ok(src.includes('admin-main'));
  assert.ok(src.includes('admin-summary-grid'));
  assert.ok(src.includes('admin-recent-section'));
  assert.ok(src.includes('admin-table'));
  assert.ok(src.includes('/analytics/faculty-admin'));
  assert.ok(src.includes('facultyAdminVerifyComplaint'));
  assert.ok(src.includes('/attachments/'));
  assert.ok(src.includes('<ResolveAIAssistant'));
  assert.ok(src.includes('Please select a target department before forwarding this verified complaint to HOD.'));
  assert.ok(src.includes('loaded?.department_id'));

  // Nonexistent classes and browser prompt/alert dialogs removed
  assert.equal(src.includes('admin-dashboard-container'), false);
  assert.equal(src.includes('admin-stats-grid'), false);
  assert.equal(src.includes('admin-stat-card'), false);
  assert.equal(src.includes('window.prompt'), false);
  assert.equal(src.includes('alert('), false);
});
