import { ApiError } from '../utils/errors.js';
import {
  isSameCanonicalRole,
  isHodRole,
  isFacultyRole,
  isSystemAdminRole
} from '../utils/roles.js';

/**
 * Centralized Complaint Lifecycle & Dual-Confirmation Policy (Task 43).
 *
 * Enforces Stage A-G rules cleanly without trusting frontend role, actor ID, or department ID.
 * Note: Persisting Stage B/C intermediate triage states and Stage E/F dual-confirmation
 * constraints in MySQL requires the proposed Migration 005 (not yet applied).
 */
export const TARGET_LIFECYCLE_STAGES = Object.freeze({
  SUBMITTED: 'submitted',
  ADMIN_VERIFIED: 'admin_verified',
  HOD_VERIFIED: 'hod_verified',
  ASSIGNED: 'assigned',
  IN_PROGRESS: 'in_progress',
  AWAITING_CONFIRMATION: 'awaiting_verification',
  CLOSED: 'closed',
  REOPENED: 'reopened',
  REJECTED: 'rejected'
});

const TRANSITION_POLICY = Object.freeze({
  [TARGET_LIFECYCLE_STAGES.SUBMITTED]: {
    [TARGET_LIFECYCLE_STAGES.ADMIN_VERIFIED]: ['Administrator'],
    [TARGET_LIFECYCLE_STAGES.REJECTED]: ['Administrator']
  },
  [TARGET_LIFECYCLE_STAGES.ADMIN_VERIFIED]: {
    [TARGET_LIFECYCLE_STAGES.HOD_VERIFIED]: ['Department Head'],
    [TARGET_LIFECYCLE_STAGES.REJECTED]: ['Department Head', 'Administrator']
  },
  [TARGET_LIFECYCLE_STAGES.HOD_VERIFIED]: {
    [TARGET_LIFECYCLE_STAGES.ASSIGNED]: ['Department Head']
  },
  management_approved: {
    [TARGET_LIFECYCLE_STAGES.ASSIGNED]: ['Department Head']
  },
  [TARGET_LIFECYCLE_STAGES.ASSIGNED]: {
    [TARGET_LIFECYCLE_STAGES.IN_PROGRESS]: ['Staff']
  },
  [TARGET_LIFECYCLE_STAGES.IN_PROGRESS]: {
    [TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION]: ['Staff']
  },
  [TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION]: {
    [TARGET_LIFECYCLE_STAGES.CLOSED]: ['Department Head', 'Student'], // Requires BOTH via evaluateDualConfirmation
    [TARGET_LIFECYCLE_STAGES.REOPENED]: ['Department Head', 'Student']
  },
  [TARGET_LIFECYCLE_STAGES.REOPENED]: {
    [TARGET_LIFECYCLE_STAGES.HOD_VERIFIED]: ['Department Head'],
    [TARGET_LIFECYCLE_STAGES.REJECTED]: ['Department Head'],
    [TARGET_LIFECYCLE_STAGES.IN_PROGRESS]: ['Staff'],
    [TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION]: ['Staff'],
    [TARGET_LIFECYCLE_STAGES.ASSIGNED]: ['Department Head']
  },
  [TARGET_LIFECYCLE_STAGES.CLOSED]: {
    [TARGET_LIFECYCLE_STAGES.REOPENED]: ['Student', 'Department Head']
  }
});

export class LifecyclePolicyService {
  /**
   * Validates scope (ownership, assignment, or department) for the authenticated user.
   */
  static validateScope(complaint, user) {
    if (!user || !user.id || !user.role) {
      throw ApiError.unauthorized('Authentication required.');
    }
    if (isSystemAdminRole(user.role)) return;

    if (isSameCanonicalRole(user.role, ['Student'])) {
      if (Number(complaint.student_id) !== Number(user.id)) {
        throw ApiError.notFound('Complaint not found.');
      }
      return;
    }

    if (isHodRole(user.role)) {
      if (!user.department_id || Number(complaint.department_id) !== Number(user.department_id)) {
        throw ApiError.forbidden('Access denied. Complaint belongs to another department.');
      }
      return;
    }

    if (isFacultyRole(user.role)) {
      if (Number(complaint.current_assigned_to) !== Number(user.id)) {
        throw ApiError.forbidden('Access denied. Complaint is not assigned to you.');
      }
      return;
    }

    throw ApiError.forbidden('Unsupported role.');
  }

  /**
   * Centralized transition validator enforcing status, role, scope, mandatory reason, and concurrency.
   */
  static validateTransition({
    complaint,
    targetStatus,
    user,
    reason = '',
    expectedCurrentStatus = null,
    requireReason = false
  }) {
    if (!complaint) {
      throw ApiError.notFound('Complaint not found.');
    }

    if (expectedCurrentStatus && complaint.status !== expectedCurrentStatus) {
      throw ApiError.conflict(
        `Concurrent modification detected. Expected status '${expectedCurrentStatus}', found '${complaint.status}'.`
      );
    }

    this.validateScope(complaint, user);

    const allowedForCurrent = TRANSITION_POLICY[complaint.status] || {};
    const allowedRoles = allowedForCurrent[targetStatus];
    if (!allowedRoles) {
      throw ApiError.badRequest(
        `Invalid lifecycle transition from '${complaint.status}' to '${targetStatus}'.`
      );
    }

    if (!isSameCanonicalRole(user.role, allowedRoles)) {
      throw ApiError.forbidden(
        `Role '${user.role}' is not authorized to transition complaint from '${complaint.status}' to '${targetStatus}'.`
      );
    }

    const trimmedReason = String(reason || '').trim();
    if (requireReason && trimmedReason.length < 5) {
      throw ApiError.badRequest('A decision reason of at least 5 characters is required.');
    }

    return {
      previousStatus: complaint.status,
      newStatus: targetStatus,
      actorUserId: user.id,
      actorRole: user.role,
      reason: trimmedReason || null,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Evaluates Stage E & Stage F Dual-Confirmation (BOTH HOD AND Student must confirm).
   * Neither confirmation alone can transition the complaint to 'closed'.
   */
  static evaluateDualConfirmation({
    complaint,
    resolution,
    existingVerifications = [],
    user,
    decision,
    remarks = ''
  }) {
    if (!complaint || !resolution) {
      throw ApiError.notFound('Complaint or resolution not found.');
    }
    if (!user || !user.id) {
      throw ApiError.unauthorized('Verification actor identity is required.');
    }
    if (complaint.status !== TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION) {
      throw ApiError.conflict('Complaint is not awaiting resolution confirmation.');
    }
    if (resolution.status && resolution.status !== 'submitted') {
      throw ApiError.conflict(
        `Resolution cycle is no longer active (current status: '${resolution.status}').`
      );
    }
    if (!isSameCanonicalRole(user.role, ['Department Head', 'Student'])) {
      throw ApiError.forbidden('Only the Department Head or submitting Student can confirm or dispute a resolution.');
    }

    this.validateScope(complaint, user);

    const normalizedDecision = String(decision || '').toLowerCase();
    if (!['accepted', 'disputed'].includes(normalizedDecision)) {
      throw ApiError.badRequest("Decision must be 'accepted' or 'disputed'.");
    }

    const trimmedRemarks = String(remarks || '').trim();
    if (normalizedDecision === 'disputed' && trimmedRemarks.length < 5) {
      throw ApiError.badRequest('Remarks (min 5 characters) are required when requesting further work or disputing.');
    }

    // Scope verifications strictly to the active resolution_id, non-legacy rows, and valid verifier roles
    const activeCycleVerifications = (existingVerifications || []).filter(
      (v) =>
        !v.is_legacy &&
        (v.resolution_id === undefined || Number(v.resolution_id) === Number(resolution.id)) &&
        isSameCanonicalRole(v.verifier_role, ['Department Head', 'Student'])
    );

    // Prevent duplicate confirmation by same role for the same resolution cycle
    const alreadyConfirmedByRole = activeCycleVerifications.some(
      (v) => isSameCanonicalRole(v.verifier_role, [user.role]) && v.verification_status === 'accepted'
    );
    if (alreadyConfirmedByRole && normalizedDecision === 'accepted') {
      throw ApiError.conflict(`${user.role} has already confirmed this resolution.`);
    }

    if (normalizedDecision === 'disputed') {
      return {
        resolutionStatus: 'disputed',
        complaintStatus: TARGET_LIFECYCLE_STAGES.REOPENED,
        isFinallyResolved: false,
        cycleIncrement: 1,
        auditEvent: {
          actorUserId: user.id,
          actorRole: user.role,
          previousStatus: complaint.status,
          newStatus: TARGET_LIFECYCLE_STAGES.REOPENED,
          reason: trimmedRemarks
        }
      };
    }

    // Accepted by current role: check if the OTHER required role has already accepted in THIS cycle
    const otherRequiredRole = isSameCanonicalRole(user.role, ['Student']) ? 'Department Head' : 'Student';
    const otherConfirmed = activeCycleVerifications.some(
      (v) => isSameCanonicalRole(v.verifier_role, [otherRequiredRole]) && v.verification_status === 'accepted'
    );

    if (otherConfirmed) {
      return {
        resolutionStatus: 'accepted',
        complaintStatus: TARGET_LIFECYCLE_STAGES.CLOSED,
        isFinallyResolved: true,
        awaitingRole: null,
        auditEvent: {
          actorUserId: user.id,
          actorRole: user.role,
          previousStatus: complaint.status,
          newStatus: TARGET_LIFECYCLE_STAGES.CLOSED,
          reason: trimmedRemarks || `Finalized after both ${otherRequiredRole} and ${user.role} confirmation.`
        }
      };
    }

    return {
      resolutionStatus: 'submitted',
      complaintStatus: TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION,
      isFinallyResolved: false,
      awaitingRole: otherRequiredRole,
      auditEvent: {
        actorUserId: user.id,
        actorRole: user.role,
        previousStatus: complaint.status,
        newStatus: complaint.status,
        reason: trimmedRemarks || `${user.role} confirmed resolution; awaiting ${otherRequiredRole} confirmation.`
      }
    };
  }

  /**
   * Enforces core lifecycle consistency invariants before persisting state.
   */
  static assertLifecycleInvariants({ complaint, resolution = null, verifications = [], targetStatus = null }) {
    const activeVerifs = (verifications || []).filter(
      (v) =>
        !v.is_legacy &&
        (!resolution || v.resolution_id === undefined || Number(v.resolution_id) === Number(resolution.id)) &&
        ['Department Head', 'Student'].includes(v.verifier_role)
    );
    const hasStudentAccept = activeVerifs.some((v) => v.verifier_role === 'Student' && v.verification_status === 'accepted');
    const hasHodAccept = activeVerifs.some((v) => v.verifier_role === 'Department Head' && v.verification_status === 'accepted');

    if (resolution && resolution.status === 'accepted' && (!hasStudentAccept || !hasHodAccept)) {
      throw ApiError.conflict('Invariant violation: resolution cannot be accepted without both Student and Department Head confirmations.');
    }

    const effectiveStatus = targetStatus || complaint?.status;
    if (effectiveStatus === TARGET_LIFECYCLE_STAGES.CLOSED && (!resolution || resolution.status !== 'accepted')) {
      throw ApiError.conflict('Invariant violation: complaint cannot be closed without an accepted resolution.');
    }
    if (effectiveStatus === TARGET_LIFECYCLE_STAGES.AWAITING_CONFIRMATION && (!resolution || resolution.status !== 'submitted')) {
      throw ApiError.conflict('Invariant violation: awaiting_verification requires an active submitted resolution.');
    }

    return true;
  }

  /**
   * Enforces active verification-role integrity (mirrors MySQL CHECK constraint):
   * Legacy rows may have NULL verifier_role; active rows MUST have a valid non-NULL role.
   */
  static assertActiveVerificationRecordIntegrity({ is_legacy = false, verifier_role = null } = {}) {
    if (is_legacy) return true;
    if (!['Department Head', 'Student'].includes(verifier_role)) {
      throw ApiError.badRequest(
        "Active verification records must specify a valid verifier_role ('Department Head' or 'Student')."
      );
    }
    return true;
  }

  /**
   * Deterministically reconciles legacy resolution cycle_number values (pure, no DB connection).
   * Ordering rule: submitted_at ASC, id ASC.
   * Stops with 409 Conflict if submitted_at is missing or ambiguous identical timestamps exist.
   */
  static reconcileLegacyResolutionCycles(resolutions = []) {
    const byComplaint = new Map();
    for (const row of resolutions) {
      if (!row || row.submitted_at === undefined || row.submitted_at === null || String(row.submitted_at).trim() === '') {
        throw ApiError.conflict(
          `Cannot deterministically reconcile resolution id=${row?.id}: missing 'submitted_at' timestamp.`
        );
      }
      const cid = Number(row.complaint_id);
      if (!byComplaint.has(cid)) byComplaint.set(cid, []);
      byComplaint.get(cid).push(row);
    }

    const updates = [];
    for (const [complaintId, rows] of byComplaint.entries()) {
      const seenTimestamps = new Set();
      for (const r of rows) {
        const parsedTime = new Date(r.submitted_at);
        if (Number.isNaN(parsedTime.getTime())) {
          throw ApiError.conflict(
            `Cannot deterministically reconcile resolution id=${r.id}: invalid 'submitted_at' value.`
          );
        }
        const ts = parsedTime.toISOString();
        if (seenTimestamps.has(ts)) {
          throw ApiError.conflict(
            `Ambiguous historical resolution ordering detected for complaint_id=${complaintId} at submitted_at=${ts}. Manual review required.`
          );
        }
        seenTimestamps.add(ts);
      }

      const sorted = [...rows].sort((a, b) => {
        const ta = new Date(a.submitted_at).getTime();
        const tb = new Date(b.submitted_at).getTime();
        if (ta !== tb) return ta - tb;
        return Number(a.id) - Number(b.id);
      });

      sorted.forEach((row, idx) => {
        updates.push({
          id: row.id,
          complaint_id: complaintId,
          cycle_number: idx + 1
        });
      });
    }

    return updates;
  }

  /**
   * Enforces verification-history stage, decision, actor_role, department_id, and snapshot consistency (Task 43.5/43.6/43.7).
   */
  static validateVerificationHistoryEvent({
    stage,
    decision,
    actor_role,
    department_id = null,
    department_name_snapshot = null
  } = {}) {
    const validStages = ['admin_triage', 'hod_triage'];
    if (!validStages.includes(stage)) {
      throw ApiError.badRequest(`Invalid verification stage '${stage}'.`);
    }
    if (stage === 'admin_triage') {
      if (actor_role !== 'Administrator') {
        throw ApiError.forbidden("Stage 'admin_triage' requires actor_role 'Administrator'.");
      }
      if (department_id !== null && department_id !== undefined) {
        throw ApiError.badRequest("Stage 'admin_triage' must not set a department_id.");
      }
      if (department_name_snapshot !== null && department_name_snapshot !== undefined) {
        throw ApiError.badRequest("Stage 'admin_triage' must not set a department_name_snapshot.");
      }
    }
    if (stage === 'hod_triage') {
      if (actor_role !== 'Department Head') {
        throw ApiError.forbidden("Stage 'hod_triage' requires actor_role 'Department Head'.");
      }
      if (!Number.isInteger(Number(department_id)) || Number(department_id) <= 0) {
        throw ApiError.badRequest("Stage 'hod_triage' requires a valid non-NULL department_id.");
      }
      if (typeof department_name_snapshot !== 'string' || department_name_snapshot.trim().length === 0) {
        throw ApiError.badRequest("Stage 'hod_triage' requires a non-empty department_name_snapshot.");
      }
    }
    const validDecisions = stage === 'hod_triage' ? ['approved', 'rejected', 'reassigned'] : ['approved', 'rejected'];
    if (!validDecisions.includes(decision)) {
      throw ApiError.badRequest(`Decision '${decision}' is not valid for stage '${stage}'.`);
    }
    return true;
  }

  /**
   * Verifies target MySQL server version >= 8.0.16 (enforced CHECK constraints) and rejects MariaDB/unknown.
   */
  static assertMySqlVersionSupportsCheck(versionString = '') {
    const raw = String(versionString || '').trim();
    if (!raw || /mariadb/i.test(raw)) {
      throw new Error(`[Migration Version Gate] Unsupported or non-MySQL server version: '${raw || 'empty'}'. MySQL >= 8.0.16 is required.`);
    }
    const match = raw.match(/^(\d+)\.(\d+)\.(\d+)/);
    if (!match) {
      throw new Error(`[Migration Version Gate] Unable to parse MySQL version '${raw}'.`);
    }
    const [, major, minor, patch] = match.map(Number);
    const supported =
      major > 8 ||
      (major === 8 && minor > 0) ||
      (major === 8 && minor === 0 && patch >= 16);

    if (!supported) {
      throw new Error(`[Migration Version Gate] MySQL ${raw} does not enforce CHECK constraints; >= 8.0.16 is required.`);
    }
    return { major, minor, patch, version: `${major}.${minor}.${patch}` };
  }

  /**
   * Quote- and comment-aware SQL statement splitter (never naive split(';')).
   * Properly preserves semicolons inside single/double-quoted strings, escaped quotes, and comments.
   * Rejects DELIMITER directives and compound BEGIN...END trigger blocks.
   */
  static parseMigrationStatements(sql = '') {
    const src = String(sql || '');
    const statements = [];
    let current = '';
    let i = 0;
    let inSingle = false;
    let inDouble = false;
    let inBacktick = false;
    let inLineComment = false;
    let inBlockComment = false;

    while (i < src.length) {
      const ch = src[i];
      const next = src[i + 1];

      if (inLineComment) {
        if (ch === '\n') inLineComment = false;
        i += 1;
        continue;
      }
      if (inBlockComment) {
        if (ch === '*' && next === '/') {
          inBlockComment = false;
          i += 2;
        } else {
          i += 1;
        }
        continue;
      }

      if (!inSingle && !inDouble && !inBacktick) {
        if (ch === '-' && next === '-' && (src[i + 2] === ' ' || src[i + 2] === '\t' || src[i + 2] === '\r' || src[i + 2] === '\n')) {
          inLineComment = true;
          i += 2;
          continue;
        }
        if (ch === '#') {
          inLineComment = true;
          i += 1;
          continue;
        }
        if (ch === '/' && next === '*') {
          inBlockComment = true;
          i += 2;
          continue;
        }
        if (ch === ';') {
          const trimmed = current.trim();
          if (trimmed) statements.push(trimmed);
          current = '';
          i += 1;
          continue;
        }
      }

      if (ch === "'" && !inDouble && !inBacktick) {
        if (inSingle && next === "'") {
          current += "''";
          i += 2;
          continue;
        }
        if (inSingle && src[i - 1] === '\\') {
          current += ch;
          i += 1;
          continue;
        }
        inSingle = !inSingle;
      } else if (ch === '"' && !inSingle && !inBacktick) {
        if (inDouble && src[i - 1] !== '\\') inDouble = false;
        else if (!inDouble) inDouble = true;
      } else if (ch === '`' && !inSingle && !inDouble) {
        inBacktick = !inBacktick;
      }

      current += ch;
      i += 1;
    }

    const trailing = current.trim();
    if (trailing) statements.push(trailing);

    for (const stmt of statements) {
      if (/^\s*DELIMITER\b/i.test(stmt)) {
        throw new Error('Unsupported DELIMITER directive in mysql2 migration SQL.');
      }
      if (/\bCREATE\s+TRIGGER\b[\s\S]*\bBEGIN\b/i.test(stmt)) {
        throw new Error('Compound BEGIN...END trigger blocks are disallowed; use single-statement triggers.');
      }
    }

    return statements;
  }

  /**
   * Executes parsed migration statements sequentially against a connection-like executor.
   * Stops immediately on first error, preserving original error and reporting exact statement index.
   */
  static async executeMigrationStatements(executor, sql, { versionString, inspectState } = {}) {
    this.assertMySqlVersionSupportsCheck(versionString);

    if (inspectState && inspectState.status !== 'clean_unapplied') {
      throw new Error(`[Migration Guard] Aborting: migration state is '${inspectState.status}'.`);
    }

    const statements = this.parseMigrationStatements(sql);
    for (let idx = 0; idx < statements.length; idx += 1) {
      const statement = statements[idx];
      try {
        await executor.query(statement);
      } catch (err) {
        const wrapped = new Error(
          `[Migration Execution Failed] Statement #${idx + 1} failed: ${err?.message || 'Unknown error'}`
        );
        wrapped.cause = err;
        wrapped.statementIndex = idx + 1;
        wrapped.failedStatement = statement;
        throw wrapped;
      }
    }

    return { executedCount: statements.length, completed: true };
  }

  /**
   * Statement-level Migration 005 state inspector (pure, no DB connection).
   * Validates actual definitions (ENUM values, FKs, CHECKs, triggers) rather than names alone.
   */
  static inspectMigration005State({
    baselineResolutionCols = ['submitted_at'],
    complaintsStatusEnum = [],
    complaintCols = [],
    complaintFks = [],
    resolutionCols = [],
    resolutionIndexes = [],
    verifCols = [],
    verifIndexes = [],
    verifConstraints = [],
    tables = [],
    historyConstraints = [],
    historyFks = [],
    triggers = [],
    conflictingObjects = [],
    unexpectedDrift = []
  } = {}) {
    const conflicts = [...(Array.isArray(conflictingObjects) ? conflictingObjects : [])];

    // Validate trigger definitions if any expected trigger names are present
    const expectedTriggers = {
      trg_cvh_no_update: { timing: 'BEFORE', event: 'UPDATE', table: 'complaint_verification_history' },
      trg_cvh_no_delete: { timing: 'BEFORE', event: 'DELETE', table: 'complaint_verification_history' }
    };
    const validTriggers = [];
    for (const trg of Array.isArray(triggers) ? triggers : []) {
      const name = typeof trg === 'string' ? trg : trg?.trigger_name;
      const spec = expectedTriggers[name];
      if (!spec) continue;
      if (typeof trg === 'string') {
        conflicts.push(`Trigger '${name}' missing definition metadata.`);
        continue;
      }
      const matches =
        trg.event_object_table === spec.table &&
        String(trg.action_timing || '').toUpperCase() === spec.timing &&
        String(trg.event_manipulation || '').toUpperCase() === spec.event &&
        String(trg.action_statement || '').toUpperCase().includes("SIGNAL SQLSTATE '45000'");
      if (!matches) {
        conflicts.push(`Trigger '${name}' has conflicting definition.`);
      } else {
        validTriggers.push(name);
      }
    }

    // Validate history FK rules (must use RESTRICT on UPDATE and DELETE)
    for (const fk of Array.isArray(historyFks) ? historyFks : []) {
      if (typeof fk === 'object' && (fk.delete_rule !== 'RESTRICT' || fk.update_rule !== 'RESTRICT')) {
        conflicts.push(`History FK '${fk.constraint_name}' must use ON DELETE RESTRICT ON UPDATE RESTRICT.`);
      }
    }

    if (conflicts.length > 0) {
      return {
        status: 'conflicting_preexisting_objects',
        conflictingObjects: conflicts
      };
    }

    if (!baselineResolutionCols.includes('submitted_at') || (Array.isArray(unexpectedDrift) && unexpectedDrift.length > 0)) {
      return {
        status: 'unexpected_schema_drift',
        details: {
          missingBaselineSubmittedAt: !baselineResolutionCols.includes('submitted_at'),
          unexpectedDrift
        }
      };
    }

    const requiredStatuses = [
      'submitted',
      'admin_verified',
      'hod_verified',
      'under_review',
      'assigned',
      'in_progress',
      'awaiting_verification',
      'reopened',
      'resolved',
      'closed',
      'rejected'
    ];
    const hasStatusEnum =
      complaintsStatusEnum.length === 0
        ? false
        : requiredStatuses.every((s) => complaintsStatusEnum.includes(s));
    const hasComplaintCols = ['admin_verified_by', 'admin_verified_at', 'hod_verified_by', 'hod_verified_at'].every((c) =>
      complaintCols.includes(c)
    );
    const hasComplaintFks = ['fk_complaints_admin_verified_by', 'fk_complaints_hod_verified_by'].every((fk) =>
      complaintFks.includes(fk)
    );
    const hasResolutionCols = resolutionCols.includes('cycle_number');
    const hasResolutionUnique = resolutionIndexes.includes('uq_resolutions_complaint_cycle');
    const hasVerifCols = ['verifier_role', 'is_legacy', 'active_resolution_id', 'active_verifier_role'].every((c) =>
      verifCols.includes(c)
    );
    const hasUniqueIndex = verifIndexes.includes('uq_res_verif_active_role');
    const hasActiveRoleCheck = verifConstraints.includes('chk_res_verif_active_role_not_null');
    const hasHistoryTable = tables.includes('complaint_verification_history');
    const hasHistoryChecks = ['chk_cvh_stage_actor', 'chk_cvh_stage_decision'].every((c) =>
      historyConstraints.includes(c)
    );
    const hasHistoryTriggers = ['trg_cvh_no_update', 'trg_cvh_no_delete'].every((t) => validTriggers.includes(t));

    const checks = [
      hasStatusEnum,
      hasComplaintCols,
      hasComplaintFks,
      hasResolutionCols,
      hasResolutionUnique,
      hasVerifCols,
      hasUniqueIndex,
      hasActiveRoleCheck,
      hasHistoryTable,
      hasHistoryChecks,
      hasHistoryTriggers
    ];

    if (checks.every(Boolean)) return { status: 'applied' };
    if (checks.every((x) => !x)) return { status: 'clean_unapplied' };

    return {
      status: 'partially_applied',
      missing: {
        statusEnum: !hasStatusEnum,
        complaintCols: !hasComplaintCols,
        complaintFks: !hasComplaintFks,
        resolutionCols: !hasResolutionCols,
        resolutionUnique: !hasResolutionUnique,
        verifCols: !hasVerifCols,
        uniqueIndex: !hasUniqueIndex,
        activeRoleCheck: !hasActiveRoleCheck,
        historyTable: !hasHistoryTable,
        historyChecks: !hasHistoryChecks,
        historyTriggers: !hasHistoryTriggers
      }
    };
  }
}
