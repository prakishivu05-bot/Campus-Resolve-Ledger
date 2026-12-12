import {
  isManagementRole,
  isSystemAdminRole
} from './roles.js';

/**
 * Least-privilege authorization check for confidential complaint reporter identity.
 * Authorized ONLY for:
 *  - Original reporter (owner)
 *  - System Admin (Administrator)
 *  - Management
 *
 * Denied for: Assigned Faculty (Staff), Faculty Admin, HOD (even same department),
 * other Students, and unrelated roles.
 */
export function canViewConfidentialReporter(complaint, user) {
  if (!complaint) return false;
  const isConf = Boolean(complaint.is_confidential ?? complaint.isConfidential);
  if (!isConf) return true;
  if (!user || !user.id) return false;

  const ownerId = complaint.reporter_user_id || complaint.student_id;
  if (ownerId && Number(ownerId) === Number(user.id)) {
    return true;
  }

  if (isSystemAdminRole(user.role) || isManagementRole(user.role)) {
    return true;
  }

  return false;
}

/**
 * Masks reporter identity fields when complaint is confidential and viewer is unauthorized.
 */
export function sanitizeComplaintForRole(complaint, user) {
  if (!complaint || typeof complaint !== 'object') return complaint;
  const isConf = Boolean(complaint.is_confidential ?? complaint.isConfidential);
  const authorized = canViewConfidentialReporter(complaint, user);

  if (!isConf || authorized) {
    return {
      ...complaint,
      is_confidential: isConf,
      reporter_identity_masked: false
    };
  }

  const masked = { ...complaint };
  const identityFields = [
    'student_id',
    'reporter_user_id',
    'student_name',
    'student_email',
    'student_identifier',
    'student_phone',
    'reporter_name',
    'reporter_email',
    'reporter_phone',
    'submitted_by_name',
    'submittedBy'
  ];

  for (const field of identityFields) {
    if (field in masked) {
      if (field.endsWith('_id')) {
        masked[field] = null;
      } else {
        masked[field] = 'Confidential Reporter';
      }
    }
  }

  masked.is_confidential = true;
  masked.reporter_identity_masked = true;
  return masked;
}
