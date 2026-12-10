import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  getUserFirstName,
  getUserFullName,
  getUserInitials,
} from '../src/utils/user-display.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pagesDir = path.resolve(__dirname, '../src/pages');

test('user-display helpers derive names and initials from authenticated user', () => {
  const student = { full_name: 'Riya Verma' };
  assert.equal(getUserFullName(student, 'Student'), 'Riya Verma');
  assert.equal(getUserFirstName(student, 'Student'), 'Riya');
  assert.equal(getUserInitials(student, 'S'), 'RV');

  const hod = { full_name: 'Dr. Kavita Rao' };
  assert.equal(getUserFirstName(hod, 'HOD'), 'Dr. Kavita');
  assert.equal(getUserInitials(hod, 'H', 1), 'D');

  assert.equal(getUserFullName(null, 'Administrator'), 'Administrator');
  assert.equal(getUserFirstName(undefined, 'Faculty Member'), 'Faculty Member');
  assert.equal(getUserInitials({}, 'U'), 'U');
});

test('dashboards do not hardcode demo identity strings or bypass AuthContext logout', () => {
  const studentSrc = fs.readFileSync(path.join(pagesDir, 'StudentDashboard.jsx'), 'utf8');
  assert.equal(studentSrc.includes('Amulya'), false, 'StudentDashboard must not hardcode Amulya');
  assert.equal(/\n\s*AK\s*\n/.test(studentSrc), false, 'StudentDashboard must not hardcode AK avatar');

  const facultySrc = fs.readFileSync(path.join(pagesDir, 'FacultyDashboard.jsx'), 'utf8');
  assert.equal(facultySrc.includes('className="faculty-profile-avatar">FM<'), false);
  assert.equal(facultySrc.includes('className="faculty-profile-name">Faculty Member<'), false);
  assert.equal(facultySrc.includes("window.location.href = '/login'"), false);

  const hodSrc = fs.readFileSync(path.join(pagesDir, 'HODDashboard.jsx'), 'utf8');
  assert.equal(hodSrc.includes('Dr. Ananya Sharma'), false, 'HODDashboard must not hardcode Dr. Ananya Sharma');
  assert.equal(hodSrc.includes('ananya.sharma@college.edu'), false);
  assert.equal(hodSrc.includes("window.location.href = '/login'"), false);

  const adminSrc = fs.readFileSync(path.join(pagesDir, 'AdminDashboard.jsx'), 'utf8');
  assert.equal(adminSrc.includes('<strong>Administrator</strong>'), false);
  assert.equal(adminSrc.includes('<span>System Admin</span>'), false);
});
