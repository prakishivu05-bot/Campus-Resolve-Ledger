import pool from '../config/database.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { signToken } from '../utils/jwt.js';
import { ApiError } from '../utils/errors.js';

/**
 * Service handling user authentication and registration workflows.
 */
export class AuthService {
  /**
   * Registers a new student. Public registration is strictly restricted to the Student role.
   * @param {object} registrationData
   * @param {object} [dbPool] - Optional database pool override for testing/mocking.
   */
  static async registerStudent(registrationData, dbPool = pool) {
    const { full_name, email, password, student_identifier, department_id } = registrationData;

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedFullName = full_name.trim();
    const normalizedStudentId = student_identifier.trim().toUpperCase();

    // 1. Check if email is already in use
    const [existingUsers] = await dbPool.query(
      'SELECT id FROM users WHERE email = ? LIMIT 1',
      [normalizedEmail]
    );
    if (existingUsers && existingUsers.length > 0) {
      throw new ApiError(409, 'An account with this email address already exists.');
    }

    // 2. Check if student identifier is already registered
    const [existingStudents] = await dbPool.query(
      'SELECT id FROM users WHERE student_identifier = ? LIMIT 1',
      [normalizedStudentId]
    );
    if (existingStudents && existingStudents.length > 0) {
      throw new ApiError(409, 'A student with this identifier (USN/Roll number) is already registered.');
    }

    // 3. If department_id is supplied, verify it exists and is active
    let validatedDeptId = null;
    let departmentName = null;
    if (department_id) {
      const [departments] = await dbPool.query(
        'SELECT id, department_name FROM departments WHERE id = ? AND is_active = TRUE LIMIT 1',
        [department_id]
      );
      if (!departments || departments.length === 0) {
        throw new ApiError(400, 'The selected department does not exist or is inactive.');
      }
      validatedDeptId = departments[0].id;
      departmentName = departments[0].department_name;
    }

    // 4. Fetch the canonical 'Student' role ID from the database
    const [roles] = await dbPool.query(
      'SELECT id, role_name FROM roles WHERE role_name = ? LIMIT 1',
      ['Student']
    );
    if (!roles || roles.length === 0) {
      throw new ApiError(500, 'Internal system error: Student role is not configured in database.');
    }
    const studentRoleId = roles[0].id;

    // 5. Hash the password with bcrypt (work factor >= 12)
    const passwordHash = await hashPassword(password);

    // 6. Insert new student into users table (with race-condition duplicate protection)
    let newUserId;
    try {
      const [result] = await dbPool.query(
        `INSERT INTO users 
          (full_name, email, password_hash, role_id, department_id, student_identifier, is_active) 
         VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
        [
          normalizedFullName,
          normalizedEmail,
          passwordHash,
          studentRoleId,
          validatedDeptId,
          normalizedStudentId
        ]
      );
      newUserId = result.insertId;
    } catch (dbError) {
      // Guard against race conditions bypassing pre-checks
      if (dbError.code === 'ER_DUP_ENTRY' || dbError.errno === 1062) {
        if (dbError.message && dbError.message.includes('student_identifier')) {
          throw new ApiError(409, 'A student with this identifier (USN/Roll number) is already registered.');
        }
        throw new ApiError(409, 'An account with this email address already exists.');
      }
      throw dbError;
    }

    // 7. Return safe user representation (no password hash)
    return {
      id: newUserId,
      full_name: normalizedFullName,
      email: normalizedEmail,
      student_identifier: normalizedStudentId,
      department_id: validatedDeptId,
      department_name: departmentName,
      role: 'Student'
    };
  }

  /**
   * Authenticates user with email and password.
   * @param {object} loginData
   * @param {object} [dbPool] - Optional database pool override for testing/mocking.
   */
  static async loginUser(loginData, dbPool = pool) {
    const { email, password } = loginData;
    const normalizedEmail = email.trim().toLowerCase();

    // 1. Query user with role and department
    const [users] = await dbPool.query(
      `SELECT 
          u.id, 
          u.full_name, 
          u.email, 
          u.password_hash, 
          u.is_active, 
          u.student_identifier, 
          u.department_id, 
          r.role_name AS role,
          d.department_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.email = ?
       LIMIT 1`,
      [normalizedEmail]
    );

    // Generic error message to prevent account enumeration
    const invalidCredentialsError = new ApiError(401, 'Invalid email or password.');

    if (!users || users.length === 0) {
      throw invalidCredentialsError;
    }

    const user = users[0];

    // 2. Verify password safely
    const isPasswordValid = await comparePassword(password, user.password_hash);
    if (!isPasswordValid) {
      throw invalidCredentialsError;
    }

    // 3. Verify user account is active
    if (!user.is_active) {
      throw new ApiError(403, 'Your account has been deactivated. Please contact the administrator.');
    }

    // 4. Issue JWT with minimal identity information
    const token = signToken({
      userId: user.id,
      roleName: user.role
    });

    // 5. Return safe user profile and token
    return {
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        student_identifier: user.student_identifier,
        department_id: user.department_id,
        department_name: user.department_name,
        role: user.role
      },
      token
    };
  }

  /**
   * Retrieves profile for currently authenticated user.
   * @param {number} userId
   * @param {object} [dbPool] - Optional database pool override for testing/mocking.
   */
  static async getUserProfile(userId, dbPool = pool) {
    const [users] = await dbPool.query(
      `SELECT 
          u.id, 
          u.full_name, 
          u.email, 
          u.student_identifier, 
          u.department_id, 
          u.is_active, 
          u.created_at, 
          r.role_name AS role,
          d.department_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.id = ?
       LIMIT 1`,
      [userId]
    );

    if (!users || users.length === 0) {
      throw new ApiError(404, 'User profile not found.');
    }

    const user = users[0];

    if (!user.is_active) {
      throw new ApiError(403, 'Account is inactive.');
    }

    // Safe representation excluding password_hash
    return {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      student_identifier: user.student_identifier,
      department_id: user.department_id,
      department_name: user.department_name,
      role: user.role,
      created_at: user.created_at
    };
  }
}
