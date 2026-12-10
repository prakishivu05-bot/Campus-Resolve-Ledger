/**
 * Six-Role Canonical Routing & Authorization Helper for Campus Resolve Ledger.
 * Preserves backward compatibility with baseline aliases ('Staff', 'Department Head', 'Administrator').
 */

export const ROLE_DASHBOARDS = Object.freeze({
  Student: '/student-dashboard',
  Staff: '/faculty-dashboard',
  Faculty: '/faculty-dashboard',
  'Faculty Admin': '/faculty-admin-dashboard',
  'Department Head': '/hod-dashboard',
  HOD: '/hod-dashboard',
  Management: '/management-dashboard',
  Administrator: '/admin-dashboard',
  'System Admin': '/admin-dashboard',
  Admin: '/admin-dashboard'
});

export function normalizeRole(role) {
  if (!role || typeof role !== 'string') return null;
  const cleaned = role.trim().toLowerCase();
  if (cleaned === 'student') return 'Student';
  if (cleaned === 'staff' || cleaned === 'faculty') return 'Staff';
  if (cleaned === 'faculty admin' || cleaned === 'faculty_admin') return 'Faculty Admin';
  if (cleaned === 'department head' || cleaned === 'hod' || cleaned === 'department_head') return 'Department Head';
  if (cleaned === 'management') return 'Management';
  if (cleaned === 'administrator' || cleaned === 'admin' || cleaned === 'system admin' || cleaned === 'system_admin') {
    return 'Administrator';
  }
  return null;
}

export function getDashboardRouteForRole(role) {
  const normalized = normalizeRole(role);
  if (!normalized) {
    return '/login';
  }
  return ROLE_DASHBOARDS[normalized] || '/login';
}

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
