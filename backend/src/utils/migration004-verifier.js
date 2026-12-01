/**
 * Migration 004 Preflight & Postflight Verifier
 * Inspects information_schema in MySQL 8.0.46 to classify migration 004 state as:
 *   - 'clean_unapplied': safe to apply 004_escalation_and_reminders.sql
 *   - 'applied': already completely applied (skip to prevent duplicate execution)
 *   - 'partial': partially applied or drifted (abort and report exact missing/present items)
 */

export const EXPECTED_ESC_COLUMNS = [
  'acknowledged_by',
  'acknowledged_at',
  'resolved_by',
  'resolution_remarks',
  'updated_at',
  'active_cycle_key'
];

export const EXPECTED_ESC_INDEXES = [
  'idx_escalations_acknowledged_by',
  'idx_escalations_resolved_by',
  'uq_escalations_active_cycle'
];

export const EXPECTED_ESC_FKS = [
  'fk_escalations_acknowledged_by',
  'fk_escalations_resolved_by'
];

export const EXPECTED_REMINDER_COLUMNS = [
  'id',
  'reminder_type',
  'entity_type',
  'entity_id',
  'reference_at',
  'recipient_user_id',
  'dispatched_at'
];

export async function inspectMigration004State(dbPool) {
  const [escCols] = await dbPool.query(
    `SELECT COLUMN_NAME, GENERATION_EXPRESSION
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'escalations'`
  );
  const escColMap = new Map(escCols.map((r) => [r.COLUMN_NAME, r]));

  const [escIdx] = await dbPool.query(
    `SELECT DISTINCT INDEX_NAME
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'escalations'`
  );
  const escIdxSet = new Set(escIdx.map((r) => r.INDEX_NAME));

  const [escFks] = await dbPool.query(
    `SELECT CONSTRAINT_NAME
     FROM information_schema.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'escalations'
       AND CONSTRAINT_TYPE = 'FOREIGN KEY'`
  );
  const escFkSet = new Set(escFks.map((r) => r.CONSTRAINT_NAME));

  const [remTables] = await dbPool.query(
    `SELECT TABLE_NAME
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder_dispatches'`
  );
  const reminderTableExists = remTables.length > 0;

  let reminderColsPresent = [];
  let reminderDedupIndexExists = false;
  let reminderFkExists = false;

  if (reminderTableExists) {
    const [rCols] = await dbPool.query(
      `SELECT COLUMN_NAME
       FROM information_schema.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reminder_dispatches'`
    );
    reminderColsPresent = rCols.map((r) => r.COLUMN_NAME);

    const [rIdx] = await dbPool.query(
      `SELECT DISTINCT INDEX_NAME
       FROM information_schema.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'reminder_dispatches'
         AND INDEX_NAME = 'uq_reminder_dedup'`
    );
    reminderDedupIndexExists = rIdx.length > 0;

    const [rFks] = await dbPool.query(
      `SELECT CONSTRAINT_NAME
       FROM information_schema.TABLE_CONSTRAINTS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'reminder_dispatches'
         AND CONSTRAINT_TYPE = 'FOREIGN KEY'
         AND CONSTRAINT_NAME = 'fk_reminder_recipient'`
    );
    reminderFkExists = rFks.length > 0;
  }

  const presentColumns = EXPECTED_ESC_COLUMNS.filter((c) => escColMap.has(c));
  const missingColumns = EXPECTED_ESC_COLUMNS.filter((c) => !escColMap.has(c));

  const presentIndexes = EXPECTED_ESC_INDEXES.filter((i) => escIdxSet.has(i));
  const missingIndexes = EXPECTED_ESC_INDEXES.filter((i) => !escIdxSet.has(i));

  const presentFks = EXPECTED_ESC_FKS.filter((f) => escFkSet.has(f));
  const missingFks = EXPECTED_ESC_FKS.filter((f) => !escFkSet.has(f));

  const missingReminderCols = reminderTableExists
    ? EXPECTED_REMINDER_COLUMNS.filter((c) => !reminderColsPresent.includes(c))
    : [...EXPECTED_REMINDER_COLUMNS];

  const totalArtifactsFound =
    presentColumns.length +
    presentIndexes.length +
    presentFks.length +
    (reminderTableExists ? 1 : 0);

  const allEscalationPartsPresent =
    missingColumns.length === 0 &&
    missingIndexes.length === 0 &&
    missingFks.length === 0;

  const allReminderPartsPresent =
    reminderTableExists &&
    missingReminderCols.length === 0 &&
    reminderDedupIndexExists &&
    reminderFkExists;

  let status;
  if (totalArtifactsFound === 0) {
    status = 'clean_unapplied';
  } else if (allEscalationPartsPresent && allReminderPartsPresent) {
    status = 'applied';
  } else {
    status = 'partial';
  }

  return {
    status,
    escalations: {
      presentColumns,
      missingColumns,
      presentIndexes,
      missingIndexes,
      presentFks,
      missingFks,
      activeCycleExpression: escColMap.get('active_cycle_key')?.GENERATION_EXPRESSION || null
    },
    reminder_dispatches: {
      exists: reminderTableExists,
      missingColumns: missingReminderCols,
      hasDedupUniqueKey: reminderDedupIndexExists,
      hasRecipientFk: reminderFkExists
    }
  };
}
