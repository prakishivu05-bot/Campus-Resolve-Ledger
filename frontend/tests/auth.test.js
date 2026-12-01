import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLE_DASHBOARDS,
  getDashboardRouteForRole,
  isRoleAllowed,
} from '../src/utils/auth-roles.js';
import {
  api,
  setTokenProvider,
  getToken,
  ApiError,
} from '../src/utils/api.js';

describe('Task 11.2 — Authentication & Role Routing Unit Tests', () => {
  const originalFetch = globalThis.fetch;
  let mockFetchCalls = [];

  // Mock in-memory storage to simulate sessionStorage / localStorage in Node environment
  class MockStorage {
    constructor() {
      this.store = new Map();
    }
    getItem(key) {
      return this.store.has(key) ? this.store.get(key) : null;
    }
    setItem(key, value) {
      this.store.set(key, String(value));
    }
    removeItem(key) {
      this.store.delete(key);
    }
    clear() {
      this.store.clear();
    }
  }

  const mockSessionStorage = new MockStorage();
  const mockLocalStorage = new MockStorage();

  function mockFetch(handler) {
    globalThis.fetch = async (url, options = {}) => {
      mockFetchCalls.push({ url, options });
      return handler(url, options);
    };
  }

  beforeEach(() => {
    mockFetchCalls = [];
    mockSessionStorage.clear();
    mockLocalStorage.clear();
    setTokenProvider(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  // 1. Role to Dashboard Mappings
  describe('1. Role to Dashboard Mappings', () => {
    test('maps canonical Student role to /student-dashboard', () => {
      assert.equal(getDashboardRouteForRole('Student'), '/student-dashboard');
      assert.equal(getDashboardRouteForRole('student'), '/student-dashboard');
    });

    test('maps canonical Staff / Faculty role to /faculty-dashboard', () => {
      assert.equal(getDashboardRouteForRole('Staff'), '/faculty-dashboard');
      assert.equal(getDashboardRouteForRole('Faculty'), '/faculty-dashboard');
      assert.equal(getDashboardRouteForRole('faculty'), '/faculty-dashboard');
    });

    test('maps Department Head / HOD role to /hod-dashboard', () => {
      assert.equal(getDashboardRouteForRole('Department Head'), '/hod-dashboard');
      assert.equal(getDashboardRouteForRole('HOD'), '/hod-dashboard');
      assert.equal(getDashboardRouteForRole('hod'), '/hod-dashboard');
    });

    test('maps Administrator / Admin role to /admin-dashboard', () => {
      assert.equal(getDashboardRouteForRole('Administrator'), '/admin-dashboard');
      assert.equal(getDashboardRouteForRole('Admin'), '/admin-dashboard');
      assert.equal(getDashboardRouteForRole('administrator'), '/admin-dashboard');
    });

    test('maps Management role to /management-dashboard', () => {
      assert.equal(getDashboardRouteForRole('Management'), '/management-dashboard');
      assert.equal(getDashboardRouteForRole('management'), '/management-dashboard');
    });

    test('returns /login for null, undefined, or unrecognized role', () => {
      assert.equal(getDashboardRouteForRole(null), '/login');
      assert.equal(getDashboardRouteForRole(undefined), '/login');
      assert.equal(getDashboardRouteForRole('GuestUser'), '/login');
    });
  });

  // 2. Role Authorization Checks
  describe('2. isRoleAllowed Permissions', () => {
    test('allows user role when present in allowedRoles array', () => {
      assert.equal(isRoleAllowed('Student', ['Student']), true);
      assert.equal(isRoleAllowed('Staff', ['Staff', 'Administrator']), true);
      assert.equal(isRoleAllowed('Administrator', ['Administrator']), true);
    });

    test('handles alias matching for Faculty/Staff and HOD/Department Head', () => {
      assert.equal(isRoleAllowed('Staff', ['Faculty']), true);
      assert.equal(isRoleAllowed('Faculty', ['Staff']), true);
      assert.equal(isRoleAllowed('Department Head', ['HOD']), true);
      assert.equal(isRoleAllowed('HOD', ['Department Head']), true);
      assert.equal(isRoleAllowed('Administrator', ['Admin']), true);
      assert.equal(isRoleAllowed('Admin', ['Administrator']), true);
    });

    test('rejects unauthorized roles', () => {
      assert.equal(isRoleAllowed('Student', ['Staff', 'Administrator']), false);
      assert.equal(isRoleAllowed('Staff', ['Student']), false);
      assert.equal(isRoleAllowed(null, ['Student']), false);
      assert.equal(isRoleAllowed(undefined, ['Student']), false);
    });
  });

  // 3. Login Workflow & Token Injection
  describe('3. Login Workflow & Token Injection', () => {
    test('successful login sets token in provider and attaches Authorization Bearer header', async () => {
      const mockUser = {
        id: 101,
        full_name: 'Test Student',
        email: 'test@campus.edu',
        role: 'Student',
        student_identifier: '1BI24CS001',
      };
      const mockToken = 'mock-jwt-token-xyz-123';

      mockFetch(async (url, options) => {
        if (url.endsWith('/auth/login')) {
          assert.equal(options.method, 'POST');
          const body = JSON.parse(options.body);
          assert.equal(body.email, 'test@campus.edu');
          assert.equal(body.password, 'Secret123!');
          return new Response(
            JSON.stringify({
              success: true,
              message: 'Authentication successful.',
              data: { user: mockUser, token: mockToken },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.endsWith('/auth/me')) {
          // Verify Bearer token attached
          const authHeader = options.headers?.get
            ? options.headers.get('Authorization')
            : options.headers?.['Authorization'];
          assert.equal(authHeader, `Bearer ${mockToken}`);
          return new Response(
            JSON.stringify({
              success: true,
              data: { user: mockUser },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        throw new Error(`Unexpected URL: ${url}`);
      });

      // 1. Perform login
      const loginResponse = await api.post('/auth/login', {
        email: 'test@campus.edu',
        password: 'Secret123!',
      });
      assert.equal(loginResponse.success, true);
      assert.equal(loginResponse.data.token, mockToken);

      // 2. Set token in provider
      setTokenProvider(() => mockToken);
      assert.equal(getToken(), mockToken);

      // 3. Call protected /auth/me endpoint
      const meResponse = await api.get('/auth/me');
      assert.equal(meResponse.success, true);
      assert.equal(meResponse.data.user.student_identifier, '1BI24CS001');
    });

    test('failed login throws ApiError with status and message', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'Invalid credentials. Please verify your email and password.',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/auth/login', {
            email: 'wrong@campus.edu',
            password: 'BadPassword',
          });
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 401);
          assert.match(err.message, /Invalid credentials/);
          return true;
        }
      );
    });
  });

  // 4. Student Registration Workflow
  describe('4. Student Registration Workflow', () => {
    test('public registration sends strict schema fields and receives 201', async () => {
      const newStudentPayload = {
        full_name: 'Rohit Sharma',
        email: '1bi24cs055@campus.edu',
        password: 'Password@123',
        student_identifier: '1BI24CS055',
      };

      mockFetch(async (url, options) => {
        assert.equal(url.endsWith('/auth/register'), true);
        assert.equal(options.method, 'POST');
        const body = JSON.parse(options.body);
        assert.equal(body.full_name, 'Rohit Sharma');
        assert.equal(body.student_identifier, '1BI24CS055');
        assert.equal(body.email, '1bi24cs055@campus.edu');
        // Role cannot be supplied by client
        assert.equal(body.role, undefined);

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Student account registered successfully.',
            data: {
              user: {
                id: 150,
                full_name: body.full_name,
                email: body.email,
                role: 'Student',
                student_identifier: body.student_identifier,
              },
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } }
        );
      });

      const response = await api.post('/auth/register', newStudentPayload);
      assert.equal(response.success, true);
      assert.equal(response.data.user.role, 'Student');
      assert.equal(response.data.user.student_identifier, '1BI24CS055');
    });

    test('registration rejects duplicates with 409 Conflict', async () => {
      mockFetch(async () => {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'A student with this identifier (USN/Roll number) is already registered.',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await assert.rejects(
        async () => {
          await api.post('/auth/register', {
            full_name: 'Existing Student',
            email: 'duplicate@campus.edu',
            password: 'Password@123',
            student_identifier: '1BI24CS001',
          });
        },
        (err) => {
          assert(err instanceof ApiError);
          assert.equal(err.status, 409);
          assert.match(err.message, /already registered/);
          return true;
        }
      );
    });
  });

  // 5. Logout & Session Clearing
  describe('5. Logout & Session Clearing', () => {
    test('clearing token provider removes Bearer header on subsequent calls', async () => {
      setTokenProvider(() => 'active-jwt-token');
      assert.equal(getToken(), 'active-jwt-token');

      // Logout clears provider
      setTokenProvider(null);
      assert.equal(getToken(), null);

      mockFetch(async (url, options) => {
        const authHeader = options.headers?.get
          ? options.headers.get('Authorization')
          : options.headers?.['Authorization'];
        assert.equal(authHeader, null);
        return new Response(
          JSON.stringify({ success: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      await api.get('/public-endpoint');
      assert.equal(mockFetchCalls.length, 1);
      const callAuth = mockFetchCalls[0].options.headers?.get
        ? mockFetchCalls[0].options.headers.get('Authorization')
        : mockFetchCalls[0].options.headers?.['Authorization'];
      assert.equal(callAuth, null);
    });
  });
});
