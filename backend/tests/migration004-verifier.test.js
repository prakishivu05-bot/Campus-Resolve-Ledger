import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectMigration004State,
  EXPECTED_ESC_COLUMNS,
  EXPECTED_ESC_INDEXES,
  EXPECTED_ESC_FKS,
  EXPECTED_REMINDER_COLUMNS
} from '../src/utils/migration004-verifier.js';

describe('Task 20.2 — Migration 004 Preflight & Postflight Verifier Tests', () => {
  function makeMockPool({ escCols = [], escIdx = [], escFks = [], remExists = false, remCols = [], remDedup = false, remFk = false }) {
    return {
      query: async (sql) => {
        if (sql.includes("TABLE_NAME = 'escalations'") && sql.includes('information_schema.COLUMNS')) {
          return [escCols.map((c) => ({ COLUMN_NAME: c, GENERATION_EXPRESSION: c === 'active_cycle_key' ? "concat(`commitment_id`,':',`escalation_level`)" : null }))];
        }
        if (sql.includes("TABLE_NAME = 'escalations'") && sql.includes('information_schema.STATISTICS')) {
          return [escIdx.map((i) => ({ INDEX_NAME: i }))];
        }
        if (sql.includes("TABLE_NAME = 'escalations'") && sql.includes('TABLE_CONSTRAINTS')) {
          return [escFks.map((f) => ({ CONSTRAINT_NAME: f }))];
        }
        if (sql.includes("TABLE_NAME = 'reminder_dispatches'") && sql.includes('information_schema.TABLES')) {
          return [remExists ? [{ TABLE_NAME: 'reminder_dispatches' }] : []];
        }
        if (sql.includes("TABLE_NAME = 'reminder_dispatches'") && sql.includes('information_schema.COLUMNS')) {
          return [remCols.map((c) => ({ COLUMN_NAME: c }))];
        }
        if (sql.includes("TABLE_NAME = 'reminder_dispatches'") && sql.includes('information_schema.STATISTICS')) {
          return [remDedup ? [{ INDEX_NAME: 'uq_reminder_dedup' }] : []];
        }
        if (sql.includes("TABLE_NAME = 'reminder_dispatches'") && sql.includes('TABLE_CONSTRAINTS')) {
          return [remFk ? [{ CONSTRAINT_NAME: 'fk_reminder_recipient' }] : []];
        }
        return [[]];
      }
    };
  }

  test('detects clean_unapplied state when no 004 artifacts exist', async () => {
    const state = await inspectMigration004State(makeMockPool({}));
    assert.equal(state.status, 'clean_unapplied');
    assert.equal(state.escalations.missingColumns.length, EXPECTED_ESC_COLUMNS.length);
    assert.equal(state.reminder_dispatches.exists, false);
  });

  test('detects applied state when all 004 columns, indexes, FKs, and reminder_dispatches exist (duplicate prevention)', async () => {
    const state = await inspectMigration004State(makeMockPool({
      escCols: ['id', 'status', ...EXPECTED_ESC_COLUMNS],
      escIdx: ['PRIMARY', ...EXPECTED_ESC_INDEXES],
      escFks: ['fk_escalations_commitment', ...EXPECTED_ESC_FKS],
      remExists: true,
      remCols: EXPECTED_REMINDER_COLUMNS,
      remDedup: true,
      remFk: true
    }));
    assert.equal(state.status, 'applied');
    assert.equal(state.escalations.missingColumns.length, 0);
    assert.ok(state.escalations.activeCycleExpression);
  });

  test('detects partial migration state when some columns exist without reminder_dispatches or FKs', async () => {
    const state = await inspectMigration004State(makeMockPool({
      escCols: ['id', 'acknowledged_by', 'acknowledged_at'],
      escIdx: ['PRIMARY'],
      escFks: [],
      remExists: false
    }));
    assert.equal(state.status, 'partial');
    assert.deepEqual(state.escalations.presentColumns, ['acknowledged_by', 'acknowledged_at']);
    assert.ok(state.escalations.missingColumns.includes('active_cycle_key'));
  });
});
