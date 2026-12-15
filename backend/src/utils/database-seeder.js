import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BCRYPT_MAX_BYTES, hashPassword } from './password.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SNAPSHOT_PATH = path.resolve(__dirname, './seed-reference-snapshot.json');

export const DEFAULT_SEED_CATEGORIES = Object.freeze([
  {
    category_name: 'Infrastructure & Facilities',
    description: 'Classrooms, laboratory equipment, washrooms, electrical fixtures, elevators, water supply, and building repairs'
  },
  {
    category_name: 'Academic & Examinations',
    description: 'Timetables, lecture scheduling, syllabus coverage, grade inquiries, and examination hall arrangements'
  },
  {
    category_name: 'Hostel & Residential',
    description: 'Room maintenance, cleanliness, hostel amenities, security, water availability, and curfew management'
  },
  {
    category_name: 'Cafeteria & Food Services',
    description: 'Food quality, hygiene, pricing, mess menu, dining hall maintenance, and drinking water dispensing'
  },
  {
    category_name: 'IT & Network Services',
    description: 'Campus Wi-Fi connectivity, computer labs, portal access, email services, and student management systems'
  },
  {
    category_name: 'Transportation & Parking',
    description: 'College bus schedules, vehicle parking allocations, transit passes, and safety on transit routes'
  },
  {
    category_name: 'Library & Information Resources',
    description: 'Book availability, digital repository access, quiet study spaces, reference assistance, and lending policies'
  },
  {
    category_name: 'Administrative & Student Accounts',
    description: 'Fee payment processing, scholarship documentation, ID cards, certificate issuance, and front-desk services'
  }
]);

export const DEFAULT_SEED_DEPARTMENTS = Object.freeze([
  { department_name: 'Computer Science & Engineering', description: 'CSE Department' },
  { department_name: 'Information Science & Engineering', description: 'ISE Department' },
  { department_name: 'Electronics & Communication Engineering', description: 'ECE Department' },
  { department_name: 'Electrical & Electronics Engineering', description: 'EEE Department' },
  { department_name: 'Mechanical Engineering', description: 'ME Department' },
  { department_name: 'Civil Engineering', description: 'CIVIL Department' }
]);

export const DEFAULT_SEED_ROLES = Object.freeze([
  { role_name: 'Student', description: 'Registered campus student authorized to submit, track, and verify complaints' },
  { role_name: 'Faculty', description: 'Departmental faculty or staff member assigned to investigate and fulfill commitments' },
  { role_name: 'HOD', description: 'Head of Department (HOD) responsible for assigning complaints and reviewing commitments' },
  { role_name: 'System Admin', description: 'System administrator with oversight of all departments, roles, audits, and configurations' },
  { role_name: 'Faculty Admin', description: 'Verifies complaint genuineness and evidence before forwarding to HOD' },
  { role_name: 'Management', description: 'Reviews optional HOD support, funding, and institutional resource requests' }
]);

export const DEFAULT_SEED_EXTERNAL_DEPARTMENTS = Object.freeze([
  {
    department_key: 'exam',
    department_name: 'Exam Department',
    description: 'Examination cell handling hall tickets, timetables, and revaluation referrals'
  },
  {
    department_key: 'placement',
    department_name: 'Placement Department',
    description: 'Training and placement office handling recruitment and internship referrals'
  }
]);

export function loadReferenceSnapshot(snapshotPath = SNAPSHOT_PATH) {
  try {
    if (fs.existsSync(snapshotPath)) {
      const parsed = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
      return {
        roles: Array.isArray(parsed.roles) && parsed.roles.length ? parsed.roles : DEFAULT_SEED_ROLES,
        categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : DEFAULT_SEED_CATEGORIES,
        departments: Array.isArray(parsed.departments) && parsed.departments.length ? parsed.departments : DEFAULT_SEED_DEPARTMENTS,
        external_departments: Array.isArray(parsed.external_departments) && parsed.external_departments.length
          ? parsed.external_departments
          : DEFAULT_SEED_EXTERNAL_DEPARTMENTS
      };
    }
  } catch {
    // Fallback to built-in reference defaults if snapshot file is unreadable
  }
  return {
    roles: DEFAULT_SEED_ROLES,
    categories: DEFAULT_SEED_CATEGORIES,
    departments: DEFAULT_SEED_DEPARTMENTS,
    external_departments: DEFAULT_SEED_EXTERNAL_DEPARTMENTS
  };
}

export function buildDefaultSeedUsers(env = process.env) {
  return [
    {
      roleCandidates: ['Student'],
      full_name: 'Campus Student',
      email: String(env.SEED_STUDENT_EMAIL || 'student@campus.edu').trim().toLowerCase(),
      departmentName: 'Computer Science & Engineering',
      student_identifier: '1BI24CS001',
      phone: '+919000000001'
    },
    {
      roleCandidates: ['Faculty', 'Staff'],
      full_name: 'Campus Faculty',
      email: String(env.SEED_FACULTY_EMAIL || 'faculty@campus.edu').trim().toLowerCase(),
      departmentName: 'Computer Science & Engineering',
      student_identifier: null,
      phone: '+919000000002'
    },
    {
      roleCandidates: ['Faculty Admin'],
      full_name: 'Faculty Admin',
      email: String(env.SEED_FACULTY_ADMIN_EMAIL || 'fadmin@campus.edu').trim().toLowerCase(),
      departmentName: 'Computer Science & Engineering',
      student_identifier: null,
      phone: '+919000000003'
    },
    {
      roleCandidates: ['HOD', 'Department Head'],
      full_name: 'Department HOD',
      email: String(env.SEED_HOD_EMAIL || 'hod@campus.edu').trim().toLowerCase(),
      departmentName: 'Computer Science & Engineering',
      student_identifier: null,
      phone: '+919000000004',
      isPrimaryHodForDepartment: true
    },
    {
      roleCandidates: ['Management'],
      full_name: 'Campus Management',
      email: String(env.SEED_MANAGEMENT_EMAIL || 'management@campus.edu').trim().toLowerCase(),
      departmentName: null,
      student_identifier: null,
      phone: '+919000000005'
    },
    {
      roleCandidates: ['System Admin', 'Administrator'],
      full_name: 'System Administrator',
      email: String(env.SEED_ADMIN_EMAIL || 'sysadmin@campus.edu').trim().toLowerCase(),
      departmentName: null,
      student_identifier: null,
      phone: '+919000000006'
    }
  ];
}

export function resolveSeedPassword({ env = process.env, argv = [] } = {}) {
  const argMatch = (argv || []).find((a) => String(a).startsWith('--password='));
  const cliPassword = argMatch ? String(argMatch).slice('--password='.length) : '';
  const rawPassword = String(cliPassword || env.SEED_DEFAULT_PASSWORD || '').trim();
  const allowDevDefault = (argv || []).includes('--dev-default');
  const isProduction = String(env.NODE_ENV || '').toLowerCase() === 'production';

  if (!rawPassword) {
    if (allowDevDefault && !isProduction) {
      return 'TestPass@123';
    }
    throw new Error(
      'SEED_DEFAULT_PASSWORD is required (minimum 8 characters, maximum 72 bytes). ' +
      'Example: SEED_DEFAULT_PASSWORD="StrongPassword@123" npm run db:seed'
    );
  }

  if (rawPassword.length < 8) {
    throw new Error('SEED_DEFAULT_PASSWORD must be at least 8 characters long.');
  }
  if (Buffer.byteLength(rawPassword, 'utf8') > BCRYPT_MAX_BYTES) {
    throw new Error(`SEED_DEFAULT_PASSWORD must not exceed ${BCRYPT_MAX_BYTES} bytes.`);
  }
  return rawPassword;
}

/**
 * Idempotently populates roles, categories, departments, optional external_departments,
 * and initial 6-role user accounts without overwriting existing users or deleting data.
 */
export async function seedDatabase(dbPool, options = {}) {
  const env = options.env || process.env;
  const argv = options.argv || [];
  const dryRun = Boolean(options.dryRun || argv.includes('--dry-run'));
  const seedPassword = resolveSeedPassword({ env, argv });
  const passwordHash = await hashPassword(seedPassword);

  const summary = {
    dryRun,
    database: null,
    rolesInserted: 0,
    categoriesInserted: 0,
    departmentsInserted: 0,
    externalDepartmentsInserted: 0,
    usersInserted: [],
    usersSkipped: [],
    hodLinked: false
  };

  const refSnapshot = options.referenceSnapshot || loadReferenceSnapshot();
  const conn = await dbPool.getConnection();
  try {
    await conn.beginTransaction();

    const [dbRows] = await conn.query('SELECT DATABASE() AS db_name');
    summary.database = dbRows?.[0]?.db_name || null;

    // 1. Ensure roles exist (only inserts missing canonical roles without renaming existing ones)
    const [existingRoles] = await conn.query('SELECT id, role_name FROM roles');
    const roleMap = new Map((existingRoles || []).map((r) => [String(r.role_name), r.id]));

    for (const roleDef of refSnapshot.roles) {
      const hasCanonicalOrLegacy =
        roleMap.has(roleDef.role_name) ||
        (roleDef.role_name === 'Faculty' && roleMap.has('Staff')) ||
        (roleDef.role_name === 'HOD' && roleMap.has('Department Head')) ||
        (roleDef.role_name === 'System Admin' && roleMap.has('Administrator'));

      if (!hasCanonicalOrLegacy) {
        if (!dryRun) {
          const [ins] = await conn.query(
            'INSERT INTO roles (role_name, description) VALUES (?, ?)',
            [roleDef.role_name, roleDef.description]
          );
          roleMap.set(roleDef.role_name, ins.insertId);
        } else {
          roleMap.set(roleDef.role_name, -1);
        }
        summary.rolesInserted += 1;
      }
    }

    // 2. Ensure categories exist
    const [existingCategories] = await conn.query('SELECT id, category_name FROM categories');
    const catSet = new Set((existingCategories || []).map((c) => String(c.category_name)));
    for (const cat of refSnapshot.categories) {
      if (!catSet.has(cat.category_name)) {
        if (!dryRun) {
          await conn.query(
            'INSERT INTO categories (category_name, description, is_active) VALUES (?, ?, TRUE)',
            [cat.category_name, cat.description]
          );
        }
        summary.categoriesInserted += 1;
      }
    }

    // 3. Ensure departments exist
    const [existingDepts] = await conn.query(
      'SELECT id, department_name, department_head_id FROM departments'
    );
    const deptMap = new Map(
      (existingDepts || []).map((d) => [String(d.department_name), { id: d.id, headId: d.department_head_id }])
    );
    for (const dept of refSnapshot.departments) {
      if (!deptMap.has(dept.department_name)) {
        if (!dryRun) {
          const [ins] = await conn.query(
            'INSERT INTO departments (department_name, description, is_active) VALUES (?, ?, TRUE)',
            [dept.department_name, dept.description]
          );
          deptMap.set(dept.department_name, { id: ins.insertId, headId: null });
        } else {
          deptMap.set(dept.department_name, { id: -1, headId: null });
        }
        summary.departmentsInserted += 1;
      }
    }

    // 4. Seed external_departments if Migration 008 table is present
    const [extTableRows] = await conn.query(
      `SELECT COUNT(*) AS cnt
       FROM INFORMATION_SCHEMA.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'external_departments'`
    );
    const hasExtTable = Number(extTableRows?.[0]?.cnt || 0) > 0;
    if (hasExtTable) {
      const [existingExt] = await conn.query('SELECT department_key FROM external_departments');
      const extSet = new Set((existingExt || []).map((e) => String(e.department_key)));
      for (const ext of refSnapshot.external_departments) {
        if (!extSet.has(ext.department_key)) {
          if (!dryRun) {
            await conn.query(
              `INSERT INTO external_departments (department_key, department_name, description, is_active)
               VALUES (?, ?, ?, 1)`,
              [ext.department_key, ext.department_name, ext.description]
            );
          }
          summary.externalDepartmentsInserted += 1;
        }
      }
    }

    // 5. Check whether users.approval_status exists (Migration 006+)
    const [colRows] = await conn.query(
      `SELECT COUNT(*) AS cnt
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'users'
         AND COLUMN_NAME = 'approval_status'`
    );
    const hasApprovalStatusCol = Number(colRows?.[0]?.cnt || 0) > 0;

    // 6. Seed initial users idempotently (never overwrite existing users)
    const usersToSeed = buildDefaultSeedUsers(env);
    for (const account of usersToSeed) {
      const roleId = account.roleCandidates.map((r) => roleMap.get(r)).find((id) => Boolean(id));
      if (!roleId) {
        summary.usersSkipped.push({ email: account.email, reason: 'missing_role' });
        continue;
      }

      const [existingUserRows] = await conn.query(
        'SELECT id FROM users WHERE email = ? LIMIT 1',
        [account.email]
      );
      if (existingUserRows && existingUserRows.length > 0) {
        summary.usersSkipped.push({
          email: account.email,
          role: account.roleCandidates[0],
          reason: 'already_exists'
        });
        continue;
      }

      if (account.student_identifier) {
        const [existingUsnRows] = await conn.query(
          'SELECT id FROM users WHERE student_identifier = ? LIMIT 1',
          [account.student_identifier]
        );
        if (existingUsnRows && existingUsnRows.length > 0) {
          summary.usersSkipped.push({
            email: account.email,
            role: account.roleCandidates[0],
            reason: 'student_identifier_already_exists'
          });
          continue;
        }
      }

      const deptInfo = account.departmentName ? deptMap.get(account.departmentName) : null;
      const departmentId = deptInfo ? deptInfo.id : null;

      let insertedUserId = -1;
      if (!dryRun) {
        if (hasApprovalStatusCol) {
          const [ins] = await conn.query(
            `INSERT INTO users
              (full_name, email, password_hash, role_id, department_id, student_identifier, phone, is_active, approval_status)
             VALUES (?, ?, ?, ?, ?, ?, ?, TRUE, 'approved')`,
            [
              account.full_name,
              account.email,
              passwordHash,
              roleId,
              departmentId,
              account.student_identifier,
              account.phone
            ]
          );
          insertedUserId = ins.insertId;
        } else {
          const [ins] = await conn.query(
            `INSERT INTO users
              (full_name, email, password_hash, role_id, department_id, student_identifier, phone, is_active)
             VALUES (?, ?, ?, ?, ?, ?, ?, TRUE)`,
            [
              account.full_name,
              account.email,
              passwordHash,
              roleId,
              departmentId,
              account.student_identifier,
              account.phone
            ]
          );
          insertedUserId = ins.insertId;
        }

        if (account.isPrimaryHodForDepartment && departmentId && !deptInfo.headId && insertedUserId > 0) {
          await conn.query(
            'UPDATE departments SET department_head_id = ? WHERE id = ? AND department_head_id IS NULL',
            [insertedUserId, departmentId]
          );
          summary.hodLinked = true;
        }
      }

      summary.usersInserted.push({
        email: account.email,
        role: account.roleCandidates[0],
        department: account.departmentName || null
      });
    }

    if (dryRun) {
      await conn.rollback();
    } else {
      await conn.commit();
    }

    return summary;
  } catch (err) {
    await conn.rollback().catch(() => {});
    throw err;
  } finally {
    conn.release();
  }
}
