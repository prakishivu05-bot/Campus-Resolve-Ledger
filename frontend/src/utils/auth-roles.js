/**
 * Canonical Role-to-Dashboard route mapping for Campus Resolve Ledger.
 *
 * Backend Roles:
 * - 'Student'
 * - 'Staff'
 * - 'Department Head'
 * - 'Administrator'
 *
 * Frontend Portals:
 * - '/student-dashboard'
 * - '/faculty-dashboard' (maps to backend 'Staff' role)
 * - '/hod-dashboard'
 * - '/admin-dashboard'
 * - '/management-dashboard' (accessible to Administrator and Department Head)
 */

export const ROLE_DASHBOARDS = Object.freeze({
  Student: '/student-dashboard',
  Staff: '/faculty-dashboard', // Existing frontend label 'Faculty' strictly maps to backend role 'Staff'
  Faculty: '/faculty-dashboard',
  'Department Head': '/hod-dashboard',
  HOD: '/hod-dashboard',
  Administrator: '/admin-dashboard',
  Admin: '/admin-dashboard',
  Management: '/management-dashboard'
});

/**
 * Normalizes any role representation into a canonical system role.
 * @param {string} role
 * @returns {string|null} Canonical role or null if invalid
 */
export function normalizeRole(role) {
  if (!role || typeof role !== 'string') return null;
  const cleaned = role.trim().toLowerCase();
  if (cleaned === 'student') return 'Student';
  if (cleaned === 'staff' || cleaned === 'faculty') return 'Staff';
  if (cleaned === 'department head' || cleaned === 'hod') return 'Department Head';
  if (cleaned === 'administrator' || cleaned === 'admin') return 'Administrator';
  if (cleaned === 'management') return 'Management';
  return null;
}

/**
 * Maps a verified backend user role to its canonical dashboard route.
 * @param {string} role
 * @returns {string} Route path
 */
export function getDashboardRouteForRole(role) {
  const normalized = normalizeRole(role);
  if (!normalized) {
    return '/login';
  }
  return ROLE_DASHBOARDS[normalized] || '/login';
}

/**
 * Checks if a user's verified role is allowed for a given route/portal.
 * @param {string} userRole
 * @param {string[]} allowedRoles
 * @returns {boolean}
 */
export function isRoleAllowed(userRole, allowedRoles) {
  if (!userRole || !Array.isArray(allowedRoles)) {
    return false;
  }
  const normUser = normalizeRole(userRole);
  if (!normUser) return false;

  return allowedRoles.some((allowed) => {
    const normAllowed = normalizeRole(allowed);
    return (normAllowed && normAllowed === normUser) || allowed === userRole;
  });
}

