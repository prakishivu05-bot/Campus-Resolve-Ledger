import { ApiError } from './errors.js';
import { CANONICAL_ROLES, normalizeCanonicalRole } from './roles.js';

/**
 * Enforces complaint-level read authorization (ownership, assignment, department isolation).
 * Returns the complaint record if authorized; throws 401/404 otherwise.
 */
export async function assertComplaintReadAccess(dbPool, complaintId, user) {
  const role = normalizeCanonicalRole(user?.role);
  if (!role || !user?.id) {
    throw ApiError.unauthorized('Authentication required.');
  }

  const [rows] = await dbPool.query(
    `SELECT c.id, c.student_id, c.reporter_user_id, c.department_id, c.is_confidential,
            ca.assigned_to AS current_assigned_to
     FROM complaints c
     LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
     WHERE c.id = ?
     LIMIT 1`,
    [complaintId]
  );

  const complaint = rows?.[0];
  if (!complaint) {
    throw ApiError.notFound('Complaint not found.');
  }

  const reporterId = Number(complaint.reporter_user_id || complaint.student_id);

  if (role === CANONICAL_ROLES.STUDENT && reporterId !== Number(user.id)) {
    throw ApiError.notFound('Complaint not found.');
  }

  if (
    role === CANONICAL_ROLES.FACULTY &&
    Number(complaint.current_assigned_to) !== Number(user.id) &&
    reporterId !== Number(user.id)
  ) {
    throw ApiError.notFound('Complaint not found.');
  }

  if (
    role === CANONICAL_ROLES.HOD &&
    (!user.department_id || Number(complaint.department_id) !== Number(user.department_id)) &&
    reporterId !== Number(user.id)
  ) {
    throw ApiError.notFound('Complaint not found.');
  }

  return complaint;
}
