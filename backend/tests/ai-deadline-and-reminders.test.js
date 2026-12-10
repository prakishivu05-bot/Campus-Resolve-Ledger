import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDeterministicAiDeadline,
  determineAiComplaintDeadline,
  extractDeadlineFromStatusRemarks
} from '../src/services/ai/ai-deadline.service.js';
import { SchedulerService } from '../src/services/scheduler.service.js';
import { loadEscalationPolicy } from '../src/config/escalation-policy.js';

test('computeDeterministicAiDeadline assigns a recent 1-2 day deadline for urgent/high priority and longer for medium/low', () => {
  const baseDate = new Date('2026-12-08T10:00:00.000Z');
  const urgentRes = computeDeterministicAiDeadline({
    title: 'Power outage in hostel',
    description: 'Entire block has no power.',
    baseDate
  });
  const highRes = computeDeterministicAiDeadline({
    title: 'Projector not working in lecture hall',
    description: 'Projector failed before morning class.',
    baseDate
  });
  const medRes = computeDeterministicAiDeadline({
    title: 'Chair armrest loose',
    description: 'Room 204 chair needs tightening.',
    baseDate
  });
  const lowRes = computeDeterministicAiDeadline({
    title: 'Notice board repaint',
    description: 'Cosmetic paint fade near library.',
    ignoreSubmittedSeverity: true,
    baseDate
  });

  assert.equal(urgentRes.deadlineDays, 1);
  assert.equal(urgentRes.deadlineDate, '2026-12-09');
  assert.equal(highRes.deadlineDays, 2);
  assert.equal(highRes.deadlineDate, '2026-12-10');
  assert.equal(medRes.deadlineDays, 5);
  assert.equal(medRes.deadlineDate, '2026-12-13');
  assert.equal(lowRes.deadlineDays, 10);
  assert.equal(lowRes.deadlineDate, '2026-12-18');
});

test('determineAiComplaintDeadline clamps AI-suggested days within priority bounds', async () => {
  const baseDate = new Date('2026-12-08T10:00:00.000Z');
  const mockAdapter = {
    primaryProvider: { isConfigured: () => true },
    generate: async () => ({
      structured: {
        priorityLevel: 'high',
        deadlineDays: 20, // should be clamped to max 3 days for high priority
        reason: 'Urgent disruption requiring immediate repair.'
      }
    })
  };

  const res = await determineAiComplaintDeadline(
    {
      title: 'Broken lab AC',
      description: 'Server rack overheating',
      severity: 'high'
    },
    { config: { enabled: true }, adapter: mockAdapter, baseDate }
  );

  assert.equal(res.priorityLevel, 'high');
  assert.equal(res.deadlineDays, 3);
  assert.equal(res.deadlineDate, '2026-12-11');
  assert.equal(res.source, 'resolve_ai');
});

test('determineAiComplaintDeadline ignores inflated student-submitted severity so AI priority is final', async () => {
  const baseDate = new Date('2026-12-08T10:00:00.000Z');
  const res = await determineAiComplaintDeadline(
    {
      title: 'Cosmetic repaint suggestion',
      description: 'Minor paint fade on corridor wall whenever possible.',
      severity: 'critical'
    },
    { config: { enabled: false }, baseDate }
  );

  assert.equal(res.priorityLevel, 'low');
  assert.equal(res.deadlineDays, 10);
  assert.equal(res.deadlineDate, '2026-12-18');
});

test('extractDeadlineFromStatusRemarks extracts AI-assigned and requested deadlines', () => {
  assert.equal(
    extractDeadlineFromStatusRemarks('Initial complaint submission (AI-assigned deadline: 2026-12-10 23:59:59 | Priority: High | Urgent)'),
    '2026-12-10 23:59:59'
  );
  assert.equal(
    extractDeadlineFromStatusRemarks('Initial complaint submission (Requested deadline: 2026-12-15)'),
    '2026-12-15'
  );
  assert.equal(extractDeadlineFromStatusRemarks('Initial complaint submission by reporter'), null);
});

test('_processR1ApproachingDeadlines notifies Faculty Admin, HOD, and Management ~3 days prior for AI-deadline complaints', async () => {
  const policy = loadEscalationPolicy({ REMINDER_DEADLINE_HOURS: '72' });
  const twoDaysLater = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  const notifications = [];

  const mockConn = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    query: async (sql, params) => {
      if (sql.includes('FROM departments d')) {
        return [[{ department_head_id: 20, hod_active: 1 }]];
      }
      if (sql.includes('WHERE r.role_name IN (?)')) {
        return [[{ id: 30 }, { id: 40 }]]; // Faculty Admin (30), Management (40)
      }
      if (sql.includes('INSERT INTO reminder_dispatches')) {
        return [{ insertId: 1 }];
      }
      if (sql.includes('INSERT INTO notifications')) {
        notifications.push({ recipient: params[0], type: params[3], title: params[4] });
        return [{ insertId: notifications.length }];
      }
      if (sql.includes('INSERT INTO audit_logs')) {
        return [{ insertId: 1 }];
      }
      return [[]];
    }
  };

  const mockDbPool = {
    getConnection: async () => mockConn,
    query: async (sql) => {
      if (sql.includes('NOT EXISTS') && sql.includes('FROM complaints c')) {
        return [[
          {
            complaint_id: 501,
            complaint_code: 'CLR-0501',
            department_id: 5,
            initial_remarks: `Initial complaint submission (AI-assigned deadline: ${twoDaysLater} | Priority: High | Urgent)`
          }
        ]];
      }
      if (sql.includes('FROM commitments cm')) {
        return [[]]; // no active commitments
      }
      return [[]];
    }
  };

  const summary = {
    eligibleReminders: 0,
    dispatchedReminders: 0,
    failures: 0
  };

  await SchedulerService._processR1ApproachingDeadlines(mockDbPool, policy, summary);

  assert.equal(summary.eligibleReminders, 1);
  assert.equal(summary.dispatchedReminders, 3);
  assert.deepEqual(
    notifications.map((n) => n.recipient).sort((a, b) => a - b),
    [20, 30, 40]
  );
});
