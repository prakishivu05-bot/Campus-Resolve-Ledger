import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  createComplaintSchema,
  assignComplaintSchema,
  updateStatusSchema,
  queryComplaintSchema
} from '../src/utils/complaint-validation.js';

describe('Complaint Validation Schemas', () => {
  describe('createComplaintSchema', () => {
    test('accepts valid complaint submission payload', () => {
      const valid = {
        title: 'Broken projector in Hall A',
        description: 'The overhead projector does not turn on during lectures.',
        category_id: 1,
        department_id: 2,
        location: 'Room 304, Academic Block',
        severity: 'high'
      };

      const result = createComplaintSchema.safeParse(valid);
      assert.equal(result.success, true);
    });

    test('accepts complaint without optional department_id', () => {
      const valid = {
        title: 'Water cooler leaking',
        description: 'Water cooler near library entrance is leaking heavily onto the floor.',
        category_id: 1,
        location: 'Library 1st floor'
      };

      const result = createComplaintSchema.safeParse(valid);
      assert.equal(result.success, true);
      assert.equal(result.data.severity, 'medium', 'Default severity should be medium');
    });

    test('rejects payload with title < 5 chars', () => {
      const invalid = {
        title: 'Bad',
        description: 'Description that is long enough for validation',
        category_id: 1,
        location: 'Campus'
      };

      const result = createComplaintSchema.safeParse(invalid);
      assert.equal(result.success, false);
      const issues = result.error.issues || result.error.errors;
      assert.ok(issues.some((e) => e.path.includes('title')));
    });

    test('rejects payload with description < 10 chars', () => {
      const invalid = {
        title: 'Valid title for issue',
        description: 'Too short',
        category_id: 1,
        location: 'Campus'
      };

      const result = createComplaintSchema.safeParse(invalid);
      assert.equal(result.success, false);
      const issues = result.error.issues || result.error.errors;
      assert.ok(issues.some((e) => e.path.includes('description')));
    });

    test('strictly rejects client injection of ownership or status fields (spoofing attempt)', () => {
      const spoofingPayloads = [
        { student_id: 999 },
        { complaint_code: 'CMP-2026-FAKE' },
        { status: 'resolved' },
        { priority_score: 100 },
        { created_at: '2026-01-01' }
      ];

      for (const extra of spoofingPayloads) {
        const payload = {
          title: 'Valid complaint title',
          description: 'Valid complaint description goes here.',
          category_id: 1,
          location: 'Lab 2',
          ...extra
        };

        const result = createComplaintSchema.safeParse(payload);
        assert.equal(result.success, false, `Must reject injected field: ${Object.keys(extra)[0]}`);
      }
    });
  });

  describe('assignComplaintSchema', () => {
    test('accepts valid assignment payload', () => {
      const valid = {
        assigned_to: 15,
        department_id: 3,
        assignment_notes: 'Please inspect the circuit breaker'
      };

      const result = assignComplaintSchema.safeParse(valid);
      assert.equal(result.success, true);
    });

    test('rejects assignment with negative assigned_to user ID', () => {
      const result = assignComplaintSchema.safeParse({ assigned_to: -1 });
      assert.equal(result.success, false);
    });
  });

  describe('updateStatusSchema', () => {
    test('accepts valid status enum values', () => {
      const valid = { status: 'in_progress', remarks: 'Work started' };
      const result = updateStatusSchema.safeParse(valid);
      assert.equal(result.success, true);
    });

    test('rejects invalid status values', () => {
      const result = updateStatusSchema.safeParse({ status: 'not_a_real_status' });
      assert.equal(result.success, false);
    });
  });

  describe('queryComplaintSchema', () => {
    test('applies defaults and coercions for pagination and filters', () => {
      const result = queryComplaintSchema.safeParse({ page: '2', limit: '20', status: 'submitted' });
      assert.equal(result.success, true);
      assert.equal(result.data.page, 2);
      assert.equal(result.data.limit, 20);
      assert.equal(result.data.status, 'submitted');
    });

    test('rejects page size limit > 50', () => {
      const result = queryComplaintSchema.safeParse({ limit: '100' });
      assert.equal(result.success, false);
    });
  });
});
