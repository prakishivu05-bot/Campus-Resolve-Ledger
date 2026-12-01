/**
 * Ownership-verified, FK-dependency-ordered cleanup for Task 20 audit fixtures.
 * Never issues broad DELETEs without exact recorded inserted IDs.
 */
export async function cleanupAuditFixtures(dbPool, fixtures) {
  const {
    runTag,
    deptName,
    deptNames = [],
    complaintCodes = [],
    createdEscalationIds = [],
    createdExtensionIds = [],
    createdResolutionIds = [],
    createdCommitmentIds = [],
    createdComplaintIds = [],
    createdUserIds = [],
    createdDeptIds = []
  } = fixtures || {};

  // 1. reminder_dispatches (entity-scoped + recipient-scoped)
  if (createdUserIds.length > 0) {
    if (createdCommitmentIds.length > 0) {
      await dbPool.query(
        "DELETE FROM reminder_dispatches WHERE recipient_user_id IN (?) AND entity_type = 'commitment' AND entity_id IN (?)",
        [createdUserIds, createdCommitmentIds]
      );
    }
    if (createdExtensionIds.length > 0) {
      await dbPool.query(
        "DELETE FROM reminder_dispatches WHERE recipient_user_id IN (?) AND entity_type = 'extension' AND entity_id IN (?)",
        [createdUserIds, createdExtensionIds]
      );
    }
    if (createdResolutionIds.length > 0) {
      await dbPool.query(
        "DELETE FROM reminder_dispatches WHERE recipient_user_id IN (?) AND entity_type = 'resolution' AND entity_id IN (?)",
        [createdUserIds, createdResolutionIds]
      );
    }
  }

  // 2. escalations & related audit_logs
  if (createdCommitmentIds.length > 0) {
    const [ownedEscs] = await dbPool.query(
      'SELECT id FROM escalations WHERE commitment_id IN (?)',
      [createdCommitmentIds]
    );
    const ownedEscIds = [...new Set([...createdEscalationIds, ...ownedEscs.map((e) => e.id)])];
    if (ownedEscIds.length > 0) {
      await dbPool.query('DELETE FROM escalations WHERE id IN (?) AND commitment_id IN (?)', [ownedEscIds, createdCommitmentIds]);
      await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'escalation' AND entity_id IN (?)", [ownedEscIds]);
    }
  }

  // 3. notifications & audit_logs for commitments/extensions/resolutions
  if (createdCommitmentIds.length > 0) {
    await dbPool.query('DELETE FROM notifications WHERE commitment_id IN (?)', [createdCommitmentIds]);
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'commitment' AND entity_id IN (?)", [createdCommitmentIds]);
  }
  if (createdExtensionIds.length > 0) {
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'extension' AND entity_id IN (?)", [createdExtensionIds]);
  }
  if (createdResolutionIds.length > 0) {
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'resolution' AND entity_id IN (?)", [createdResolutionIds]);
  }

  // 4. deadline_extensions & resolutions (before commitments/complaints due to FK RESTRICT)
  if (createdExtensionIds.length > 0 && createdCommitmentIds.length > 0) {
    await dbPool.query(
      'DELETE FROM deadline_extensions WHERE id IN (?) AND commitment_id IN (?)',
      [createdExtensionIds, createdCommitmentIds]
    );
  }
  if (createdResolutionIds.length > 0 && createdComplaintIds.length > 0) {
    await dbPool.query(
      'DELETE FROM resolutions WHERE id IN (?) AND complaint_id IN (?)',
      [createdResolutionIds, createdComplaintIds]
    );
  }

  // 5. commitments
  if (createdCommitmentIds.length > 0 && createdComplaintIds.length > 0) {
    await dbPool.query(
      'DELETE FROM commitments WHERE id IN (?) AND complaint_id IN (?)',
      [createdCommitmentIds, createdComplaintIds]
    );
  }

  // 6. complaint children & complaints
  if (createdComplaintIds.length > 0) {
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'complaint' AND entity_id IN (?)", [createdComplaintIds]);
    await dbPool.query('DELETE FROM notifications WHERE complaint_id IN (?)', [createdComplaintIds]);
    await dbPool.query('DELETE FROM complaint_assignments WHERE complaint_id IN (?)', [createdComplaintIds]);
    await dbPool.query('DELETE FROM complaint_status_history WHERE complaint_id IN (?)', [createdComplaintIds]);
    if (complaintCodes.length > 0) {
      await dbPool.query(
        'DELETE FROM complaints WHERE id IN (?) AND complaint_code IN (?)',
        [createdComplaintIds, complaintCodes]
      );
    }
  }

  // 7. users (must clear department_head_id first)
  if (createdUserIds.length > 0) {
    await dbPool.query('DELETE FROM audit_logs WHERE actor_user_id IN (?)', [createdUserIds]);
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'user' AND entity_id IN (?)", [createdUserIds]);
    await dbPool.query('DELETE FROM notifications WHERE recipient_user_id IN (?)', [createdUserIds]);
    if (createdDeptIds.length > 0) {
      if (Array.isArray(deptNames) && deptNames.length > 0) {
        await dbPool.query(
          'UPDATE departments SET department_head_id = NULL WHERE id IN (?) AND department_name IN (?)',
          [createdDeptIds, deptNames]
        );
      } else if (deptName) {
        await dbPool.query(
          'UPDATE departments SET department_head_id = NULL WHERE id IN (?) AND department_name = ?',
          [createdDeptIds, deptName]
        );
      }
    }
    if (runTag) {
      await dbPool.query(
        'DELETE FROM users WHERE id IN (?) AND email LIKE ?',
        [createdUserIds, `%${runTag}@audit.test`]
      );
    }
  }

  // 8. departments
  if (createdDeptIds.length > 0) {
    await dbPool.query("DELETE FROM audit_logs WHERE entity_type = 'department' AND entity_id IN (?)", [createdDeptIds]);
    if (Array.isArray(deptNames) && deptNames.length > 0) {
      await dbPool.query(
        'DELETE FROM departments WHERE id IN (?) AND department_name IN (?)',
        [createdDeptIds, deptNames]
      );
    } else if (deptName) {
      await dbPool.query(
        'DELETE FROM departments WHERE id IN (?) AND department_name = ?',
        [createdDeptIds, deptName]
      );
    }
  }
}
