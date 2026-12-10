import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { ComplaintService } from './complaint.service.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had',
  'was', 'were', 'are', 'is', 'been', 'being', 'will', 'would', 'could', 'should',
  'not', 'but', 'our', 'your', 'their', 'there', 'here', 'near', 'into', 'onto',
  'about', 'issue', 'problem', 'complaint', 'please', 'help', 'fix', 'urgent'
]);

export const detectDraftSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    description: z.string().trim().max(4000).optional().default(''),
    category_id: z.number().int().positive().optional().nullable(),
    department_id: z.number().int().positive().optional().nullable(),
    location: z.string().trim().max(150).optional().default('')
  })
  .strict();

export const duplicateReviewSchema = z
  .object({
    potential_duplicate_id: z.number().int().positive(),
    decision: z.enum(['confirmed_duplicate', 'not_duplicate']),
    review_notes: z.string().trim().max(1000).optional().default('')
  })
  .strict();

export function extractKeywords(text) {
  const tokens = String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return [...new Set(tokens)];
}

function jaccard(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function scoreCandidate(source, candidate) {
  const srcTitle = new Set(extractKeywords(source.title));
  const candTitle = new Set(extractKeywords(candidate.title));
  const srcAll = new Set(extractKeywords(`${source.title} ${source.description}`));
  const candAll = new Set(extractKeywords(`${candidate.title} ${candidate.description}`));

  const titleSim = jaccard(srcTitle, candTitle);
  const bodySim = jaccard(srcAll, candAll);
  const textScore = Math.max(titleSim, bodySim) * 0.65 + Math.min(titleSim, bodySim) * 0.15;

  const signals = [];
  let bonus = 0;

  if (source.category_id && candidate.category_id && Number(source.category_id) === Number(candidate.category_id)) {
    bonus += 0.12;
    signals.push('Shared category');
  }

  if (source.department_id && candidate.department_id) {
    if (Number(source.department_id) === Number(candidate.department_id)) {
      bonus += 0.08;
      signals.push('Shared department');
    } else {
      bonus -= 0.1;
    }
  }

  const srcLoc = new Set(extractKeywords(source.location));
  const candLoc = new Set(extractKeywords(candidate.location));
  const locSim = jaccard(srcLoc, candLoc);
  if (locSim > 0) {
    bonus += 0.1 * locSim;
    signals.push('Similar location');
  }

  const sharedKeywords = [...srcAll].filter((k) => candAll.has(k)).slice(0, 5);
  if (sharedKeywords.length > 0) {
    signals.push(`Shared keywords: ${sharedKeywords.join(', ')}`);
  }

  // Require meaningful text overlap; if both descriptions have >= 3 keywords, prevent same-title different-problem false positives
  const srcDescKeywords = extractKeywords(source.description);
  const candDescKeywords = extractKeywords(candidate.description);
  if (srcDescKeywords.length >= 3 && candDescKeywords.length >= 3) {
    const descSim = jaccard(new Set(srcDescKeywords), new Set(candDescKeywords));
    if (descSim < 0.15) {
      return null;
    }
  }
  if (bodySim < 0.18 && titleSim < 0.2) {
    return null;
  }

  const rawScore = Math.max(0, Math.min(1, textScore + bonus));
  const similarityScore = Number((rawScore * 100).toFixed(2));
  if (similarityScore < 30) {
    return null;
  }

  const matchType = similarityScore >= 60 && (titleSim >= 0.3 || bodySim >= 0.35)
    ? 'likely_duplicate'
    : 'broadly_related';

  const similarityCategory =
    similarityScore >= 85 && titleSim >= 0.6
      ? 'exact_duplicate'
      : matchType === 'likely_duplicate'
        ? 'highly_similar'
        : 'related_issue';

  return {
    similarity_score: similarityScore,
    match_type: matchType,
    similarity_category: similarityCategory,
    confidence: similarityScore >= 65 ? 'high' : similarityScore >= 45 ? 'medium' : 'low',
    matching_signals: signals
  };
}

/**
 * Deterministic, privacy-safe related & duplicate complaint detection service.
 * Never exposes another student's identity or private complaint details,
 * and never automatically rejects, merges, or mutates complaint lifecycle state.
 */
export class DuplicateDetectionService {
  static MAX_CANDIDATE_SCAN = 50;

  static async _fetchBoundedCandidates(source, { excludeId = null, user }, dbPool = pool) {
    const where = ["c.status <> 'rejected'", 'c.created_at >= DATE_SUB(NOW(), INTERVAL 180 DAY)'];
    const params = [];

    if (excludeId) {
      where.push('c.id <> ?');
      params.push(excludeId);
    }

    // Strict role-scoped retrieval for non-Student authorities
    if (user.role === 'Staff') {
      where.push('ca.assigned_to = ?');
      params.push(user.id);
    } else if (user.role === 'Department Head') {
      if (!user.department_id) return [];
      where.push('c.department_id = ?');
      params.push(user.department_id);
    }

    if (source.category_id && !source.department_id) {
      where.push('(c.category_id = ? OR c.location IS NOT NULL)');
      params.push(Number(source.category_id));
    }

    const [rows] = await dbPool.query(
      `SELECT c.id, c.complaint_code, c.category_id, cat.category_name,
              c.department_id, dept.department_name, c.title, c.description,
              c.location, c.status, c.created_at
       FROM complaints c
       LEFT JOIN categories cat ON c.category_id = cat.id
       LEFT JOIN departments dept ON c.department_id = dept.id
       LEFT JOIN complaint_assignments ca ON c.id = ca.complaint_id AND ca.unassigned_at IS NULL
       WHERE ${where.join(' AND ')}
       ORDER BY c.created_at DESC
       LIMIT ?`,
      [...params, this.MAX_CANDIDATE_SCAN]
    );
    return rows || [];
  }

  static _formatCandidatesForRole(scored, user) {
    if (user.role === 'Student') {
      // Strictly privacy-safe: no IDs, codes, titles, descriptions, locations, or student identities
      return scored.map((c) => ({
        match_type: c.match_type,
        confidence: c.confidence,
        similarity_score: c.similarity_score,
        matching_signals: c.matching_signals
      }));
    }

    return scored.map((c) => ({
      complaint_id: c.id,
      complaint_code: c.complaint_code,
      title: c.title,
      category_name: c.category_name || null,
      department_name: c.department_name || null,
      status: c.status,
      match_type: c.match_type,
      confidence: c.confidence,
      similarity_score: c.similarity_score,
      matching_signals: c.matching_signals
    }));
  }

  static async detectForDraft(rawDraft, user, dbPool = pool) {
    if (!user || !user.id) {
      throw ApiError.unauthorized('Authentication required.');
    }

    const draft = detectDraftSchema.parse(rawDraft || {});
    const keywords = extractKeywords(`${draft.title} ${draft.description}`);
    if (keywords.length < 3) {
      return {
        outcome: 'insufficient_information',
        abstained: true,
        reason: 'Please enter a more specific title and description (at least 3 meaningful keywords) to check for related complaints.',
        canStillSubmit: true,
        candidates: []
      };
    }

    const rows = await this._fetchBoundedCandidates(draft, { user }, dbPool);
    const scored = [];
    for (const row of rows) {
      const s = scoreCandidate(draft, row);
      if (s) {
        scored.push({ ...row, ...s });
      }
    }
    scored.sort((a, b) => b.similarity_score - a.similarity_score);
    const top = scored.slice(0, 5);

    if (top.length === 0) {
      return {
        outcome: 'no_candidates',
        abstained: false,
        canStillSubmit: true,
        candidates: []
      };
    }

    return {
      outcome: 'candidates_found',
      abstained: false,
      canStillSubmit: true,
      notice:
        user.role === 'Student'
          ? 'A potentially related issue may already be under review. You can still submit your complaint.'
          : 'Potential related complaints found within your authorized scope. Human review is required.',
      candidates: this._formatCandidatesForRole(top, user)
    };
  }

  static async detectForComplaint(complaintId, user, dbPool = pool) {
    if (!user || !user.id) {
      throw ApiError.unauthorized('Authentication required.');
    }

    // Enforces Student ownership, Staff assignment, HOD dept scope, and Admin access
    const complaint = await ComplaintService.getComplaintById(complaintId, user, dbPool);
    const keywords = extractKeywords(`${complaint.title} ${complaint.description}`);
    if (keywords.length < 3) {
      return {
        outcome: 'insufficient_information',
        abstained: true,
        reason: 'Complaint text has insufficient keywords for deterministic similarity matching.',
        candidates: [],
        reviews: []
      };
    }

    const rows = await this._fetchBoundedCandidates(complaint, { excludeId: complaint.id, user }, dbPool);
    const scored = [];
    for (const row of rows) {
      const s = scoreCandidate(complaint, row);
      if (s) scored.push({ ...row, ...s });
    }
    scored.sort((a, b) => b.similarity_score - a.similarity_score);
    const top = scored.slice(0, 5);

    let reviews = [];
    if (user.role !== 'Student') {
      const [revRows] = await dbPool.query(
        `SELECT dr.id, dr.complaint_id, dr.potential_duplicate_id, dr.similarity_score,
                dr.review_status, dr.reviewed_by, dr.review_notes, dr.reviewed_at
         FROM duplicate_reviews dr
         WHERE dr.complaint_id = ?
         ORDER BY dr.created_at DESC`,
        [complaint.id]
      );
      reviews = revRows || [];
    }

    return {
      outcome: top.length > 0 ? 'candidates_found' : 'no_candidates',
      abstained: false,
      candidates: this._formatCandidatesForRole(top, user),
      reviews
    };
  }

  static async recordDuplicateReview(complaintId, payload, user, ipAddress = null, dbPool = pool) {
    if (!user || (user.role !== 'Administrator' && user.role !== 'Department Head')) {
      throw ApiError.forbidden('Only Administrators and Department Heads can record duplicate reviews.');
    }

    const parsed = duplicateReviewSchema.parse(payload || {});
    if (Number(complaintId) === Number(parsed.potential_duplicate_id)) {
      throw ApiError.badRequest('A complaint cannot be marked as a duplicate of itself.');
    }

    // Enforce scope on both complaints
    const primary = await ComplaintService.getComplaintById(complaintId, user, dbPool);
    const secondary = await ComplaintService.getComplaintById(parsed.potential_duplicate_id, user, dbPool);
    const scoreObj = scoreCandidate(primary, secondary);
    const similarityScore = scoreObj ? scoreObj.similarity_score : 0;

    const connection = await dbPool.getConnection();
    let reviewId;
    let previousDecision = null;
    try {
      await connection.beginTransaction();

      // Lock primary complaint row to serialize concurrent duplicate-review writes on the same complaint
      await connection.query('SELECT id FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);

      const [existing] = await connection.query(
        `SELECT id, review_status FROM duplicate_reviews
         WHERE (complaint_id = ? AND potential_duplicate_id = ?)
            OR (complaint_id = ? AND potential_duplicate_id = ?)
         LIMIT 1 FOR UPDATE`,
        [complaintId, parsed.potential_duplicate_id, parsed.potential_duplicate_id, complaintId]
      );

      if (existing && existing.length > 0) {
        reviewId = existing[0].id;
        previousDecision = existing[0].review_status;
        await connection.query(
          `UPDATE duplicate_reviews
           SET review_status = ?, reviewed_by = ?, review_notes = ?, reviewed_at = CURRENT_TIMESTAMP
           WHERE id = ?`,
          [parsed.decision, user.id, parsed.review_notes || null, reviewId]
        );
      } else {
        const [ins] = await connection.query(
          `INSERT INTO duplicate_reviews
            (complaint_id, potential_duplicate_id, similarity_score, review_status, reviewed_by, review_notes, reviewed_at)
           VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
          [complaintId, parsed.potential_duplicate_id, similarityScore, parsed.decision, user.id, parsed.review_notes || null]
        );
        reviewId = ins.insertId;
      }

      await AuditService.logEvent(connection, {
        actorUserId: user.id,
        entityType: 'duplicate_review',
        entityId: reviewId,
        action: 'duplicate_review_recorded',
        oldValues: previousDecision ? { review_status: previousDecision } : null,
        newValues: {
          complaint_id: Number(complaintId),
          potential_duplicate_id: parsed.potential_duplicate_id,
          review_status: parsed.decision
        },
        ipAddress
      });

      await connection.commit();
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }

    // Notify complaint owner(s) ONLY after commit succeeds and transaction connection is released
    let notificationsSent = 0;
    let notificationWarning = false;
    if (previousDecision !== parsed.decision) {
      const targets = [primary];
      if (secondary.student_id !== primary.student_id) {
        targets.push(secondary);
      }

      const notifType =
        parsed.decision === 'confirmed_duplicate'
          ? 'duplicate_review_confirmed'
          : 'duplicate_review_cleared';

      for (const targetComplaint of targets) {
        const code = targetComplaint.complaint_code || `#${targetComplaint.id}`;
        const message =
          parsed.decision === 'confirmed_duplicate'
            ? `Your complaint (${code}) was reviewed by an authorized reviewer and marked as a confirmed duplicate of an existing report. Your complaint remains recorded and no automatic status change was made.`
            : `Your complaint (${code}) was reviewed for potential overlap and marked as not a duplicate. It will continue through standard review.`;

        try {
          await NotificationService.createNotification(
            {
              recipient_user_id: targetComplaint.student_id,
              complaint_id: targetComplaint.id,
              notification_type: notifType,
              title: 'Complaint Duplicate Review Update',
              message
            },
            null,
            dbPool,
            { validateEntities: false }
          );
          notificationsSent++;
        } catch (notifErr) {
          notificationWarning = true;
          console.warn(
            `[Duplicate Review Notification Warning] Failed to persist notification for complaint_id=${targetComplaint.id}: ${notifErr?.message || 'unknown error'}`
          );
        }
      }
    }

    return {
      id: reviewId,
      complaint_id: Number(complaintId),
      potential_duplicate_id: parsed.potential_duplicate_id,
      similarity_score: similarityScore,
      review_status: parsed.decision,
      reviewed_by: user.id,
      review_notes: parsed.review_notes || null,
      notifications_sent: notificationsSent,
      notification_warning: notificationWarning
    };
  }

  static async getDuplicateReviewHistory(complaintId, user, dbPool = pool) {
    if (!user || !user.id) {
      throw ApiError.unauthorized('Authentication required.');
    }

    // Enforces Student ownership, Staff assignment, HOD dept scope, and Admin access
    const complaint = await ComplaintService.getComplaintById(complaintId, user, dbPool);

    if (user.role !== 'Department Head' && user.role !== 'Administrator') {
      return {
        authorizedForHistory: false,
        currentReviews: [],
        auditHistory: [],
        limitation: 'Duplicate review history and reviewer details are restricted to Department Heads and Administrators.'
      };
    }

    const [reviewRows] = await dbPool.query(
      `SELECT dr.id, dr.complaint_id, dr.potential_duplicate_id, dr.similarity_score,
              dr.review_status, dr.reviewed_by, u.full_name AS reviewer_name,
              dr.review_notes, dr.created_at, dr.reviewed_at
       FROM duplicate_reviews dr
       LEFT JOIN users u ON dr.reviewed_by = u.id
       WHERE dr.complaint_id = ?
       ORDER BY COALESCE(dr.reviewed_at, dr.created_at) DESC`,
      [complaint.id]
    );

    const reviewIds = (reviewRows || []).map((r) => r.id);
    let auditRows = [];
    if (reviewIds.length > 0) {
      const [rawAudits] = await dbPool.query(
        `SELECT al.id, al.actor_user_id, u.full_name AS actor_name, al.entity_id,
                al.action, al.old_values, al.new_values, al.created_at
         FROM audit_logs al
         LEFT JOIN users u ON al.actor_user_id = u.id
         WHERE al.entity_type = 'duplicate_review'
           AND al.action = 'duplicate_review_recorded'
           AND al.entity_id IN (${reviewIds.map(() => '?').join(', ')})
         ORDER BY al.created_at DESC, al.id DESC`,
        reviewIds
      );
      auditRows = rawAudits || [];
    }

    const seenEntityIds = new Set();
    const auditHistory = auditRows.map((a) => {
      const isLatestForEntity = !seenEntityIds.has(a.entity_id);
      seenEntityIds.add(a.entity_id);
      const parsedNew = typeof a.new_values === 'string' ? JSON.parse(a.new_values) : a.new_values || {};
      const parsedOld = typeof a.old_values === 'string' ? JSON.parse(a.old_values) : a.old_values || null;
      return {
        audit_id: a.id,
        review_id: a.entity_id,
        actor_user_id: a.actor_user_id,
        actor_name: a.actor_name || null,
        action: a.action,
        previous_status: parsedOld?.review_status || null,
        recorded_status: parsedNew?.review_status || null,
        potential_duplicate_id: parsedNew?.potential_duplicate_id || null,
        lifecycle_state: isLatestForEntity ? 'current' : 'superseded',
        created_at: a.created_at
      };
    });

    return {
      authorizedForHistory: true,
      currentReviews: (reviewRows || []).map((r) => ({
        id: r.id,
        complaint_id: r.complaint_id,
        potential_duplicate_id: r.potential_duplicate_id,
        similarity_score: r.similarity_score,
        review_status: r.review_status,
        reviewed_by: r.reviewed_by,
        reviewer_name: r.reviewer_name || null,
        review_notes: r.review_notes || null,
        reviewed_at: r.reviewed_at || r.created_at || null
      })),
      auditHistory,
      limitation:
        'duplicate_reviews stores only the latest decision per pair; earlier decisions appear only if matching audit_logs records exist.'
    };
  }
}
