/**
 * Six-Role Canonical Authorization Model for Campus Resolve Ledger.
 * Preserves backward compatibility with baseline aliases ('Staff', 'Department Head', 'Administrator').
 */

export const CANONICAL_ROLES = Object.freeze({
  STUDENT: 'Student',
  FACULTY: 'Faculty',
  FACULTY_ADMIN: 'Faculty Admin',
  HOD: 'HOD',
  MANAGEMENT: 'Management',
  SYSTEM_ADMIN: 'System Admin'
});

const ROLE_ALIAS_MAP = new Map([
  ['student', 'Student'],
  ['faculty', 'Faculty'],
  ['staff', 'Faculty'],
  ['faculty admin', 'Faculty Admin'],
  ['faculty_admin', 'Faculty Admin'],
  ['hod', 'HOD'],
  ['department head', 'HOD'],
  ['department_head', 'HOD'],
  ['management', 'Management'],
  ['system admin', 'System Admin'],
  ['system_admin', 'System Admin'],
  ['administrator', 'System Admin'],
  ['admin', 'System Admin']
]);

export function normalizeCanonicalRole(role) {
  if (!role || typeof role !== 'string') return null;
  return ROLE_ALIAS_MAP.get(role.trim().toLowerCase()) || null;
}

export function isSameCanonicalRole(userRole, allowedRoles = []) {
  const normUser = normalizeCanonicalRole(userRole);
  if (!normUser) return false;
  return allowedRoles.some((allowed) => normalizeCanonicalRole(allowed) === normUser || allowed === userRole);
}

export function isFacultyRole(role) {
  return normalizeCanonicalRole(role) === CANONICAL_ROLES.FACULTY;
}

export function isHodRole(role) {
  return normalizeCanonicalRole(role) === CANONICAL_ROLES.HOD;
}

export function isFacultyAdminRole(role) {
  return normalizeCanonicalRole(role) === CANONICAL_ROLES.FACULTY_ADMIN;
}

export function isManagementRole(role) {
  return normalizeCanonicalRole(role) === CANONICAL_ROLES.MANAGEMENT;
}

export function isSystemAdminRole(role) {
  return normalizeCanonicalRole(role) === CANONICAL_ROLES.SYSTEM_ADMIN;
}
