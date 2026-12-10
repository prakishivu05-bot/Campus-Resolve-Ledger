/**
 * Pure registration payload builders matching backend strict Zod schemas:
 * - registerFacultySchema (POST /api/auth/register-faculty)
 * - registerPrivilegedSchema (POST /api/auth/register-privileged)
 */

export const PRIVILEGED_ROLES = Object.freeze(['Faculty Admin', 'HOD', 'Management']);

export function resolveDepartmentId(selectedDepartment, departments = []) {
  if (selectedDepartment === null || selectedDepartment === undefined) return null;
  const raw = String(selectedDepartment).trim();
  if (!raw) return null;

  if (/^\d+$/.test(raw)) {
    const num = Number(raw);
    return Number.isInteger(num) && num > 0 ? num : null;
  }

  const upper = raw.toUpperCase();
  if (!Array.isArray(departments) || departments.length === 0) return null;

  const match = departments.find((d) => {
    const code = String(d?.department_code || d?.code || '').trim().toUpperCase();
    const name = String(d?.department_name || d?.name || '').trim().toUpperCase();
    return code === upper || name === upper;
  });

  if (!match || match.id === undefined || match.id === null) return null;
  const numericId = Number(match.id);
  return Number.isInteger(numericId) && numericId > 0 ? numericId : null;
}

export function buildFacultyRegistrationPayload({
  fullName,
  email,
  phone,
  password,
  selectedDepartment,
  departments = []
}) {
  const departmentId = resolveDepartmentId(selectedDepartment, departments);
  const payload = {
    full_name: String(fullName || '').trim(),
    email: String(email || '').trim(),
    phone: String(phone || '').trim(),
    password: String(password || '')
  };
  if (departmentId !== null) {
    payload.department_id = departmentId;
  }
  return payload;
}

export function buildPrivilegedRegistrationPayload({
  fullName,
  email,
  phone,
  password,
  requestedRole,
  selectedDepartment,
  departments = []
}) {
  if (!PRIVILEGED_ROLES.includes(requestedRole)) {
    throw new Error(`Invalid privileged role: ${requestedRole}`);
  }
  const departmentId = resolveDepartmentId(selectedDepartment, departments);
  const payload = {
    full_name: String(fullName || '').trim(),
    email: String(email || '').trim(),
    phone: String(phone || '').trim(),
    password: String(password || ''),
    requested_role: requestedRole
  };
  if (departmentId !== null) {
    payload.department_id = departmentId;
  }
  return payload;
}
