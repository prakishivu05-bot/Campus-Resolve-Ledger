import pool from '../config/database.js';
import { hashPassword, comparePassword } from '../utils/password.js';
import { signToken } from '../utils/jwt.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { normalizeCanonicalRole } from '../utils/roles.js';

/**
 * Service handling user authentication and registration workflows.
 */
export class AuthService {
  /**
   * Best-effort authentication audit logger.
   * Never throws or exposes credentials/tokens if audit persistence fails.
   */
  static async _safeLogAuthEvent(dbPool, auditData) {
    try {
      await AuditService.logEvent(dbPool, auditData);
    } catch (err) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('[Auth Audit Warning]', err?.message || 'Failed to record auth audit event.');
      }
    }
  }

  /**
   * Registers a new student. Public registration is strictly restricted to the Student role.
   * @param {object} registrationData
   * @param {object} [dbPool] - Optional database pool override for testing/mocking.
   * @param {object} [context] - Optional request context (e.g. { ipAddress }).
   */
  static async registerStudent(registrationData, dbPool = pool, context = {}) {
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

    // 7. Record non-sensitive registration audit event
    await this._safeLogAuthEvent(dbPool, {
      actorUserId: newUserId,
      entityType: 'user',
      entityId: newUserId,
      action: 'student_registered',
      newValues: {
        role: 'Student',
        department_id: validatedDeptId
      },
      ipAddress: context?.ipAddress || null
    });

    // 8. Return safe user representation (no password hash)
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
   * Public Faculty registration (requires phone; never grants Faculty Admin privileges).
   */
  static async registerFaculty(registrationData, dbPool = pool, context = {}) {
    const { full_name, email, password, phone, department_id } = registrationData;
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedFullName = full_name.trim();
    const normalizedPhone = phone.trim();

    const [existingUsers] = await dbPool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    if (existingUsers && existingUsers.length > 0) {
      throw new ApiError(409, 'An account with this email address already exists.');
    }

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

    const [roles] = await dbPool.query(
      "SELECT id, role_name FROM roles WHERE role_name IN ('Faculty', 'Staff') LIMIT 1"
    );
    if (!roles || roles.length === 0) {
      throw new ApiError(500, 'Internal system error: Faculty role is not configured in database.');
    }
    const passwordHash = await hashPassword(password);

    const [result] = await dbPool.query(
      `INSERT INTO users
        (full_name, email, password_hash, role_id, department_id, phone, is_active)
       VALUES (?, ?, ?, ?, ?, ?, TRUE)`,
      [normalizedFullName, normalizedEmail, passwordHash, roles[0].id, validatedDeptId, normalizedPhone]
    );

    await this._safeLogAuthEvent(dbPool, {
      actorUserId: result.insertId,
      entityType: 'user',
      entityId: result.insertId,
      action: 'faculty_registered',
      newValues: { role: roles[0].role_name, department_id: validatedDeptId },
      ipAddress: context?.ipAddress || null
    });

    return {
      id: result.insertId,
      full_name: normalizedFullName,
      email: normalizedEmail,
      phone: normalizedPhone,
      department_id: validatedDeptId,
      department_name: departmentName,
      role: roles[0].role_name,
      approval_status: 'approved'
    };
  }

  /**
   * Privileged role request (Faculty Admin, HOD, Management).
   * Enters pending approval state (is_active = FALSE, approval_status = 'pending') until System Admin approves.
   * Never allows System Admin / Administrator registration.
   */
  static async registerPrivilegedRole(registrationData, dbPool = pool, context = {}) {
    const { full_name, email, password, phone, department_id, requested_role } = registrationData;
    const allowedPrivileged = new Set(['Faculty Admin', 'HOD', 'Management']);
    if (!allowedPrivileged.has(requested_role)) {
      throw new ApiError(403, 'Requested role cannot be self-registered.');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedFullName = full_name.trim();
    const normalizedPhone = phone.trim();

    const [existingUsers] = await dbPool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [normalizedEmail]);
    if (existingUsers && existingUsers.length > 0) {
      throw new ApiError(409, 'An account with this email address already exists.');
    }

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

    const roleLookup = requested_role === 'HOD' ? ['HOD', 'Department Head'] : [requested_role];
    const [roles] = await dbPool.query(
      `SELECT id, role_name FROM roles WHERE role_name IN (${roleLookup.map(() => '?').join(', ')}) LIMIT 1`,
      roleLookup
    );
    if (!roles || roles.length === 0) {
      throw new ApiError(500, `Role '${requested_role}' is not configured in database (Migration 006 required).`);
    }
    const passwordHash = await hashPassword(password);

    const [result] = await dbPool.query(
      `INSERT INTO users
        (full_name, email, password_hash, role_id, department_id, phone, is_active, approval_status)
       VALUES (?, ?, ?, ?, ?, ?, FALSE, 'pending')`,
      [normalizedFullName, normalizedEmail, passwordHash, roles[0].id, validatedDeptId, normalizedPhone]
    );

    await this._safeLogAuthEvent(dbPool, {
      actorUserId: result.insertId,
      entityType: 'user',
      entityId: result.insertId,
      action: 'privileged_registration_requested',
      newValues: { requested_role: roles[0].role_name, approval_status: 'pending' },
      ipAddress: context?.ipAddress || null
    });

    return {
      id: result.insertId,
      full_name: normalizedFullName,
      email: normalizedEmail,
      phone: normalizedPhone,
      department_id: validatedDeptId,
      department_name: departmentName,
      role: roles[0].role_name,
      approval_status: 'pending'
    };
  }

  /**
   * Authenticates user with email and password.
   * @param {object} loginData
   * @param {object} [dbPool] - Optional database pool override for testing/mocking.
   * @param {object} [context] - Optional request context (e.g. { ipAddress }).
   */
  static async loginUser(loginData, dbPool = pool, context = {}) {
    const rawIdentifier = String(loginData.email || loginData.identifier || '').trim();
    const { password } = loginData;
    const isEmailLogin = rawIdentifier.includes('@');
    const normalizedEmail = rawIdentifier.toLowerCase();
    const normalizedPhone = rawIdentifier;
    const phoneDigits = rawIdentifier.replace(/\D/g, '');
    const ipAddress = context?.ipAddress || null;

    // 1. Query user with role and department by email or phone number
    const whereClause = isEmailLogin
      ? 'WHERE u.email = ?'
      : "WHERE (u.phone = ? OR (? <> '' AND REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(u.phone, ''), ' ', ''), '-', ''), '(', ''), ')', '') = ?))";
    const queryParams = isEmailLogin ? [normalizedEmail] : [normalizedPhone, phoneDigits, phoneDigits];

    const [users] = await dbPool.query(
      `SELECT 
          u.id, 
          u.full_name, 
          u.email, 
          u.phone,
          u.password_hash, 
          u.is_active, 
          u.approval_status,
          u.student_identifier, 
          u.department_id, 
          r.role_name AS role,
          d.department_name
       FROM users u
       JOIN roles r ON u.role_id = r.id
       LEFT JOIN departments d ON u.department_id = d.id
       ${whereClause}
       LIMIT 1`,
      queryParams
    );

    // Generic error message to prevent account enumeration
    const invalidCredentialsError = new ApiError(401, 'Invalid email/phone or password.');

    if (!users || users.length === 0) {
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: null,
        entityType: 'auth',
        entityId: 0,
        action: 'login_failed',
        newValues: { reason: 'invalid_credentials' },
        ipAddress
      });
      throw invalidCredentialsError;
    }

    const user = users[0];

    // 2. Verify password safely
    const isPasswordValid = await comparePassword(password, user.password_hash);
    if (!isPasswordValid) {
      // Do not record actorUserId or email so failed login logs cannot be used to enumerate accounts
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: null,
        entityType: 'auth',
        entityId: 0,
        action: 'login_failed',
        newValues: { reason: 'invalid_credentials' },
        ipAddress
      });
      throw invalidCredentialsError;
    }

    // 3. Check privileged approval status & account activation
    if (user.approval_status === 'pending') {
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        action: 'login_failed',
        newValues: { reason: 'approval_pending' },
        ipAddress
      });
      throw new ApiError(403, 'Your privileged account is pending System Admin approval.');
    }

    if (user.approval_status === 'rejected') {
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        action: 'login_failed',
        newValues: { reason: 'approval_rejected' },
        ipAddress
      });
      throw new ApiError(403, 'Your privileged account request was rejected by System Admin.');
    }

    if (!user.is_active) {
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: user.id,
        entityType: 'user',
        entityId: user.id,
        action: 'login_failed',
        newValues: { reason: 'account_inactive' },
        ipAddress
      });
      throw new ApiError(403, 'Your account has been deactivated. Please contact the administrator.');
    }

    // 3b. Enforce selected-role vs actual-role validation when role is provided
    // Note: Faculty Admin accounts sign in through the Faculty option on the login page
    // and are routed to /faculty-admin-dashboard based on their authenticated role.
    const requestedRoleRaw = loginData.role || loginData.selected_role || null;
    if (requestedRoleRaw) {
      const normRequested = normalizeCanonicalRole(requestedRoleRaw);
      const normActual = normalizeCanonicalRole(user.role);
      const isFacultyAdminViaFaculty =
        normRequested === 'Faculty' && normActual === 'Faculty Admin';
      if (!normRequested || !normActual || (normRequested !== normActual && !isFacultyAdminViaFaculty)) {
        await this._safeLogAuthEvent(dbPool, {
          actorUserId: user.id,
          entityType: 'user',
          entityId: user.id,
          action: 'login_failed',
          newValues: { reason: 'role_mismatch', selected_role: requestedRoleRaw, actual_role: user.role },
          ipAddress
        });
        throw new ApiError(
          403,
          `Selected role (${requestedRoleRaw}) does not match this account. Please select the correct role and try again.`
        );
      }
    }

    // 4. Issue JWT with minimal identity information
    const token = signToken({
      userId: user.id,
      roleName: user.role
    });

    // 5. Record successful login event (never log token or password)
    await this._safeLogAuthEvent(dbPool, {
      actorUserId: user.id,
      entityType: 'user',
      entityId: user.id,
      action: 'login_success',
      newValues: { role: user.role },
      ipAddress
    });

    // 6. Return safe user profile and token
    return {
      user: {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        phone: user.phone || null,
        student_identifier: user.student_identifier,
        department_id: user.department_id,
        department_name: user.department_name,
        role: user.role,
        approval_status: user.approval_status || 'approved'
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
          u.phone,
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
      phone: user.phone || null,
      student_identifier: user.student_identifier,
      department_id: user.department_id,
      department_name: user.department_name,
      role: user.role,
      created_at: user.created_at
    };
  }

  /**
   * Updates login credentials (email, phone, and/or password) for the authenticated user.
   */
  static async updateCredentials(userId, payload, dbPool = pool, context = {}) {
    const ipAddress = context?.ipAddress || null;
    const [rows] = await dbPool.query(
      'SELECT id, email, phone, password_hash, is_active FROM users WHERE id = ? LIMIT 1',
      [userId]
    );
    const current = rows?.[0];
    if (!current) {
      throw new ApiError(404, 'User account not found.');
    }
    if (!current.is_active) {
      throw new ApiError(403, 'Account is inactive.');
    }

    const updates = [];
    const params = [];
    const changedFields = [];

    if (payload.email !== undefined) {
      const normalizedEmail = String(payload.email).trim().toLowerCase();
      if (normalizedEmail !== String(current.email || '').toLowerCase()) {
        const [dupRows] = await dbPool.query(
          'SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1',
          [normalizedEmail, userId]
        );
        if (dupRows && dupRows.length > 0) {
          throw new ApiError(409, 'An account with this email address already exists.');
        }
        updates.push('email = ?');
        params.push(normalizedEmail);
        changedFields.push('email');
      }
    }

    if (payload.phone !== undefined) {
      const normalizedPhone = payload.phone ? String(payload.phone).trim() : null;
      if (normalizedPhone !== (current.phone || null)) {
        updates.push('phone = ?');
        params.push(normalizedPhone);
        changedFields.push('phone');
      }
    }

    if (payload.new_password) {
      const validCurrent = await comparePassword(payload.current_password || '', current.password_hash);
      if (!validCurrent) {
        throw new ApiError(401, 'Current password is incorrect.');
      }
      const newHash = await hashPassword(payload.new_password);
      updates.push('password_hash = ?');
      params.push(newHash);
      changedFields.push('password');
    }

    if (updates.length > 0) {
      params.push(userId);
      await dbPool.query(
        `UPDATE users SET ${updates.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        params
      );
      await this._safeLogAuthEvent(dbPool, {
        actorUserId: userId,
        entityType: 'user',
        entityId: userId,
        action: 'credentials_updated',
        newValues: { updated_fields: changedFields },
        ipAddress
      });
      if (changedFields.includes('password')) {
        try {
          await NotificationService.createNotification(
            {
              recipient_user_id: userId,
              complaint_id: null,
              notification_type: 'password_updated',
              title: 'Password Updated Successfully',
              message: 'Your account password was updated. Use your new password for future sign-ins.'
            },
            null,
            dbPool
          );
        } catch {
          // Non-blocking notification dispatch
        }
      }
    }

    return this.getUserProfile(userId, dbPool);
  }
}
