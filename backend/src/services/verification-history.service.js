import { ApiError } from '../utils/errors.js';
import { LifecyclePolicyService } from './lifecycle-policy.service.js';

/**
 * Append-only Verification History Service (Task 43.7).
 * Must execute inside the caller's active DB transaction alongside the complaint triage update.
 * Never trusts caller-supplied actor_user_id, actor_role, or department_name_snapshot.
 */
export class VerificationHistoryService {
  static async recordTriageDecision(
    connection,
    { complaint, stage, decision, authenticatedUser, remarks = null }
  ) {
    if (!connection || typeof connection.query !== 'function') {
      throw ApiError.internal('Active database transaction connection is required.');
    }
    if (!complaint || !complaint.id) {
      throw ApiError.notFound('Complaint not found.');
    }
    if (!authenticatedUser || !authenticatedUser.id || !authenticatedUser.role) {
      throw ApiError.unauthorized('Authenticated actor identity is required.');
    }

    // Derive actor_user_id and actor_role strictly from authenticatedUser
    const actorUserId = Number(authenticatedUser.id);
    const actorRole = authenticatedUser.role;

    let departmentId = null;
    let departmentNameSnapshot = null;

    if (stage === 'hod_triage') {
      if (actorRole !== 'Department Head') {
        throw ApiError.forbidden("Only an authenticated Department Head can record 'hod_triage'.");
      }
      if (
        !authenticatedUser.department_id ||
        Number(authenticatedUser.department_id) !== Number(complaint.department_id)
      ) {
        throw ApiError.forbidden('Access denied. HOD is not authorized for this complaint department.');
      }

      // Fetch authoritative department name from DB (ignore any caller-invented snapshot)
      const [deptRows] = await connection.query(
        'SELECT id, department_name FROM departments WHERE id = ? LIMIT 1',
        [complaint.department_id]
      );
      if (!deptRows || deptRows.length === 0 || !String(deptRows[0].department_name || '').trim()) {
        throw ApiError.badRequest('Authoritative department record is missing or has an empty name.');
      }
      departmentId = Number(deptRows[0].id);
      departmentNameSnapshot = String(deptRows[0].department_name).trim();
    }

    LifecyclePolicyService.validateVerificationHistoryEvent({
      stage,
      decision,
      actor_role: actorRole,
      department_id: departmentId,
      department_name_snapshot: departmentNameSnapshot
    });

    const [result] = await connection.query(
      `INSERT INTO complaint_verification_history
        (complaint_id, stage, decision, actor_user_id, actor_role, department_id, department_name_snapshot, remarks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        complaint.id,
        stage,
        decision,
        actorUserId,
        actorRole,
        departmentId,
        departmentNameSnapshot,
        remarks ? String(remarks).trim() : null
      ]
    );

    return {
      id: result?.insertId || null,
      complaint_id: complaint.id,
      stage,
      decision,
      actor_user_id: actorUserId,
      actor_role: actorRole,
      department_id: departmentId,
      department_name_snapshot: departmentNameSnapshot
    };
  }
}
