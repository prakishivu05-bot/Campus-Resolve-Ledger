import { createContext, useState, useEffect, useCallback } from 'react';
import { api, setTokenProvider, ApiError } from '../utils/api.js';

export const AuthContext = createContext(null);

const STORAGE_KEY_TOKEN = 'crl_access_token';
const STORAGE_KEY_USER = 'crl_auth_user';

/**
 * Centralized Authentication Provider for Campus Resolve Ledger.
 *
 * Implements session-scoped JWT management, live profile restoration via GET /api/auth/me,
 * dynamic token injection into the API client, and clean session termination.
 */
export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => {
    try {
      return sessionStorage.getItem(STORAGE_KEY_TOKEN) || null;
    } catch {
      return null;
    }
  });

  const [user, setUser] = useState(() => {
    try {
      const stored = sessionStorage.getItem(STORAGE_KEY_USER);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Synchronize token provider for api.js whenever token state changes
  useEffect(() => {
    setTokenProvider(() => token);
  }, [token]);

  /**
   * Clears all session storage tokens and user metadata.
   */
  const clearSession = useCallback(() => {
    try {
      sessionStorage.removeItem(STORAGE_KEY_TOKEN);
      sessionStorage.removeItem(STORAGE_KEY_USER);
      sessionStorage.removeItem('campusResolveDemoSession');
    } catch {
      // Ignore storage errors in restricted browser contexts
    }
    setToken(null);
    setUser(null);
    setTokenProvider(null);
    setError(null);
  }, []);

  /**
   * Restores authenticated session on initial mount by validating token with backend.
   */
  useEffect(() => {
    let isMounted = true;

    async function restoreSession() {
      const existingToken = sessionStorage.getItem(STORAGE_KEY_TOKEN);
      if (!existingToken) {
        if (isMounted) {
          clearSession();
          setLoading(false);
        }
        return;
      }

      try {
        setTokenProvider(() => existingToken);
        const response = await api.get('/auth/me');

        if (isMounted) {
          if (response?.success && response.data?.user) {
            const activeUser = response.data.user;
            if (activeUser.is_active === false || activeUser.is_active === 0) {
              clearSession();
              setError('Account has been deactivated. Please contact campus administration.');
            } else {
              setUser(activeUser);
              setToken(existingToken);
              try {
                sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(activeUser));
              } catch {}
            }
          } else {
            clearSession();
          }
        }
      } catch (err) {
        // Token expired, invalid signature, or revoked
        if (isMounted) {
          clearSession();
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    restoreSession();

    return () => {
      isMounted = false;
    };
  }, [clearSession]);

  /**
   * Logs in a user with verified credentials against POST /api/auth/login.
   * @param {string} email
   * @param {string} password
   * @returns {Promise<object>} Authenticated user profile
   */
  const login = async (email, password, selectedRole = null) => {
    setError(null);

    try {
      const response = await api.post('/auth/login', {
        email: email.trim().toLowerCase(),
        password,
        ...(selectedRole ? { role: selectedRole } : {})
      });

      if (response?.success && response.data?.token && response.data?.user) {
        const { token: receivedToken, user: authenticatedUser } = response.data;

        if (authenticatedUser.is_active === false || authenticatedUser.is_active === 0) {
          throw new ApiError('Your account has been deactivated. Please contact the administrator.', 403);
        }

        setToken(receivedToken);
        setUser(authenticatedUser);

        try {
          sessionStorage.setItem(STORAGE_KEY_TOKEN, receivedToken);
          sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(authenticatedUser));
          sessionStorage.setItem(
            'campusResolveDemoSession',
            JSON.stringify({
              role: authenticatedUser.role === 'Staff' ? 'Faculty' : authenticatedUser.role,
              loginId: authenticatedUser.email,
              loginTime: new Date().toISOString()
            })
          );
        } catch {}

        setTokenProvider(() => receivedToken);
        return authenticatedUser;
      }

      throw new ApiError(response?.message || 'Authentication failed. Please try again.', 401);
    } catch (err) {
      const message =
        err.message ||
        (err.status === 401 ? 'Invalid email or password.' : 'Login failed. Please check your network connection.');
      setError(message);
      throw err;
    }
  };

  /**
   * Registers a new student via POST /api/auth/register.
   * Public registration is strictly restricted to students.
   * @param {object} studentData - { full_name, email, password, student_identifier, department_id? }
   * @returns {Promise<object>} Registered student record
   */
  const register = async (studentData) => {
    setError(null);

    try {
      const payload = {
        full_name: studentData.full_name?.trim(),
        email: studentData.email?.trim().toLowerCase(),
        password: studentData.password,
        student_identifier: studentData.student_identifier?.trim().toUpperCase(),
        department_id: studentData.department_id ? Number(studentData.department_id) : undefined
      };

      const response = await api.post('/auth/register', payload);

      if (response?.success && response.data?.user) {
        return response.data.user;
      }

      throw new ApiError(response?.message || 'Registration failed.', 400);
    } catch (err) {
      const message = err.message || 'Registration failed. Please review your details and retry.';
      setError(message);
      throw err;
    }
  };

  /**
   * Terminates the current authenticated session.
   */
  const logout = () => {
    clearSession();
  };

  /**
   * Refreshes the user profile from the backend.
   */
  const fetchCurrentUser = async () => {
    if (!token) return null;
    try {
      const res = await api.get('/auth/me');
      if (res?.data?.user) {
        setUser(res.data.user);
        try {
          sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(res.data.user));
        } catch {}
        return res.data.user;
      }
      return null;
    } catch {
      clearSession();
      return null;
    }
  };

  /**
   * Updates login credentials (email, phone, and/or password) for the authenticated user.
   */
  const updateCredentials = async (payload) => {
    const res = await api.patch('/auth/credentials', payload);
    const updatedUser = res?.data?.user;
    if (updatedUser) {
      setUser(updatedUser);
      try {
        sessionStorage.setItem(STORAGE_KEY_USER, JSON.stringify(updatedUser));
      } catch {}
    }
    return updatedUser;
  };

  const contextValue = {
    user,
    token,
    loading,
    error,
    login,
    register,
    logout,
    fetchCurrentUser,
    updateCredentials,
    isAuthenticated: Boolean(user && token)
  };

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
}
