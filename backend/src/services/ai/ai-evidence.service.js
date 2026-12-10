import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import pool from '../../config/database.js';
import { loadAiConfig } from '../../config/ai.config.js';
import { AiProviderAdapter } from './ai-provider.adapter.js';
import { AiContextService } from './ai-context.service.js';
import { ApiError } from '../../utils/errors.js';
import {
  COMPLAINT_UPLOAD_DIR,
  RESOLUTION_UPLOAD_DIR,
  ALLOWED_EVIDENCE_TYPES,
  detectVerifiedMimeType
} from '../../middleware/upload.js';

export const analyzeEvidenceRequestSchema = z
  .object({
    includeResolutionEvidence: z.boolean().optional().default(true),
    externalTransmissionAuthorized: z.boolean().optional().default(false)
  })
  .strict({
    message: 'Unexpected fields in evidence analysis request.'
  });

export const evidenceAnalysisResponseSchema = z
  .object({
    summary: z.string().min(1),
    observed_details: z.array(z.string()),
    relevance: z.string().min(1),
    missing_information: z.array(z.string()),
    inconsistencies: z.array(z.string()),
    limitations: z.array(z.string()),
    confidence: z
      .object({
        level: z.enum(['low', 'medium', 'high']),
        explanation: z.string().min(1)
      })
      .strict(),
    human_review_required: z.boolean(),
    disclaimer: z.string().min(1)
  })
  .strict();

const ADVISORY_DISCLAIMER =
  'AI findings are strictly advisory and do not establish file authenticity, identity, or complaint validity. Human verification is required.';

/**
 * Resolve AI Multimodal Evidence Analysis Service.
 * Strictly advisory: never modifies, approves, rejects, assigns, escalates, or closes complaints.
 */
export class AiEvidenceAnalysisService {
  constructor({
    config = loadAiConfig(),
    adapter = null,
    contextService = null,
    dbPool = pool,
    complaintUploadDir = COMPLAINT_UPLOAD_DIR,
    resolutionUploadDir = RESOLUTION_UPLOAD_DIR
  } = {}) {
    this.config = config;
    this.adapter = adapter || new AiProviderAdapter(config);
    this.dbPool = dbPool;
    this.contextService = contextService || new AiContextService(dbPool);
    this.complaintUploadDir = path.resolve(complaintUploadDir);
    this.resolutionUploadDir = path.resolve(resolutionUploadDir);
  }

  _buildAbstention({ reason, limitations = [], sources = { complaintEvidence: [], resolutionEvidence: [], skipped: [] } }) {
    return {
      abstained: true,
      summary: reason,
      observed_details: [],
      relevance: 'Unable to evaluate evidence relevance automatically.',
      missing_information: [],
      inconsistencies: [],
      limitations,
      confidence: {
        level: 'low',
        explanation: reason
      },
      human_review_required: true,
      disclaimer: ADVISORY_DISCLAIMER,
      sources
    };
  }

  _resolveSafePath(attachment, baseDir) {
    const storedName = String(attachment.stored_filename || '');
    const rawStoragePath = String(attachment.storage_path || '');
    if (!storedName || storedName.includes('..') || /[\\/]/.test(storedName) || rawStoragePath.includes('..')) {
      return null;
    }
    const dirWithSep = baseDir.endsWith(path.sep) ? baseDir : `${baseDir}${path.sep}`;
    const resolved = path.resolve(baseDir, path.basename(storedName));
    if (!resolved.startsWith(dirWithSep)) {
      return null;
    }
    return resolved;
  }

  _extractReadableText(bytes, mimeType) {
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) return '';
    if (mimeType === 'application/pdf') {
      // Lightweight safe extraction of printable ASCII text runs from PDF content streams (no code execution)
      const raw = bytes.toString('latin1');
      const matches = raw.match(/\(([^()\\]{3,200})\)/g) || [];
      const text = matches
        .map((m) => m.slice(1, -1).replace(/[^\x20-\x7E]/g, ' ').trim())
        .filter((s) => /[a-zA-Z0-9]{2,}/.test(s))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      return text.slice(0, 1500);
    }
    return '';
  }

  async _inspectAttachments(rows, sourceType, baseDir, maxFiles, maxFileBytes) {
    const valid = [];
    const skipped = [];

    for (const row of rows) {
      if (valid.length >= maxFiles) {
        skipped.push({
          id: row.id,
          source_type: sourceType,
          original_filename: row.original_filename,
          reason: 'file_count_limit_exceeded'
        });
        continue;
      }

      const resolvedPath = this._resolveSafePath(row, baseDir);
      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        skipped.push({
          id: row.id,
          source_type: sourceType,
          original_filename: row.original_filename,
          reason: 'missing_file'
        });
        continue;
      }

      const stat = await fs.promises.stat(resolvedPath);
      if (stat.size <= 0 || stat.size > maxFileBytes) {
        skipped.push({
          id: row.id,
          source_type: sourceType,
          original_filename: row.original_filename,
          reason: stat.size <= 0 ? 'empty_file' : 'oversized_file'
        });
        continue;
      }

      let verifiedMime;
      try {
        verifiedMime = await detectVerifiedMimeType(resolvedPath);
      } catch {
        skipped.push({
          id: row.id,
          source_type: sourceType,
          original_filename: row.original_filename,
          reason: 'invalid_signature_or_unsupported_format'
        });
        continue;
      }

      if (!ALLOWED_EVIDENCE_TYPES[verifiedMime]) {
        skipped.push({
          id: row.id,
          source_type: sourceType,
          original_filename: row.original_filename,
          reason: 'unsupported_format'
        });
        continue;
      }

      const bytes = await fs.promises.readFile(resolvedPath);
      const extractedText = this._extractReadableText(bytes, verifiedMime);
      valid.push({
        id: row.id,
        source_type: sourceType,
        resolution_id: row.resolution_id || null,
        original_filename: row.original_filename,
        mime_type: verifiedMime,
        file_size: stat.size,
        uploaded_at: row.uploaded_at || null,
        extracted_text_preview: extractedText,
        base64Data: bytes.toString('base64')
      });
    }

    return { valid, skipped };
  }

  async analyzeComplaintEvidence(complaintId, payload = {}, user) {
    if (!this.config.enabled) {
      throw new ApiError(503, 'Resolve AI is currently disabled.');
    }

    const parsedReq = analyzeEvidenceRequestSchema.parse(payload || {});
    const context = await this.contextService.getAuthorizedComplaintContext(complaintId, user);
    const numericId = await this.contextService.resolveComplaintId(complaintId);

    const [complaintAttRows] = await this.dbPool.query(
      `SELECT id, complaint_id, resolution_id, original_filename, stored_filename, mime_type, file_size, storage_path, uploaded_at
       FROM attachments
       WHERE complaint_id = ? AND resolution_id IS NULL
       ORDER BY id ASC`,
      [numericId]
    );

    let resolutionAttRows = [];
    if (parsedReq.includeResolutionEvidence) {
      const [resRows] = await this.dbPool.query(
        `SELECT a.id, a.complaint_id, a.resolution_id, a.original_filename, a.stored_filename, a.mime_type, a.file_size, a.storage_path, a.uploaded_at
         FROM attachments a
         JOIN resolutions r ON a.resolution_id = r.id
         WHERE r.complaint_id = ? AND a.complaint_id IS NULL
         ORDER BY a.id ASC`,
        [numericId]
      );
      resolutionAttRows = resRows || [];
    }

    const maxFiles = this.config.evidenceMaxFiles || 5;
    const maxFileBytes = this.config.evidenceMaxFileBytes || 10 * 1024 * 1024;

    const compInspected = await this._inspectAttachments(
      complaintAttRows || [],
      'complaint_evidence',
      this.complaintUploadDir,
      maxFiles,
      maxFileBytes
    );
    const remainingBudget = Math.max(0, maxFiles - compInspected.valid.length);
    const resInspected = await this._inspectAttachments(
      resolutionAttRows,
      'resolution_evidence',
      this.resolutionUploadDir,
      remainingBudget,
      maxFileBytes
    );

    const validAll = [...compInspected.valid, ...resInspected.valid];
    const skippedAll = [...compInspected.skipped, ...resInspected.skipped];
    const sourcesSummary = {
      complaintEvidence: compInspected.valid.map(({ base64Data, ...meta }) => meta),
      resolutionEvidence: resInspected.valid.map(({ base64Data, ...meta }) => meta),
      skipped: skippedAll
    };

    if (validAll.length === 0) {
      return this._buildAbstention({
        reason:
          skippedAll.length > 0
            ? 'No analyzable evidence files passed format, signature, existence, and size checks.'
            : 'No evidence attachments are associated with this complaint.',
        limitations: skippedAll.map((s) => `${s.original_filename}: ${s.reason}`),
        sources: sourcesSummary
      });
    }

    // Privacy gate: never transmit private complaint evidence externally unless explicitly enabled
    if (!this.config.allowExternalEvidenceTransmission || !parsedReq.externalTransmissionAuthorized) {
      return this._buildAbstention({
        reason:
          'External evidence transmission is disabled or not explicitly authorized for this request. Human review is required.',
        limitations: [
          'External AI evidence transmission requires explicit operator configuration (AI_ALLOW_EXTERNAL_EVIDENCE=true) and user authorization.',
          ...skippedAll.map((s) => `${s.original_filename}: ${s.reason}`)
        ],
        sources: sourcesSummary
      });
    }

    const systemInstruction = [
      'You are Resolve AI performing strictly advisory evidence analysis for Campus Resolve Ledger.',
      'Distinguish direct observations from interpretations.',
      'Distinguish student-submitted complaint_evidence from staff-submitted resolution_evidence.',
      'Never claim an image or document is authentic, never infer identity, and never accuse any person of wrongdoing.',
      'Never fabricate details when evidence is unclear; list limitations explicitly.'
    ].join('\n');

    const promptPayload = {
      complaint: {
        complaint_code: context.complaint_code,
        category: context.category,
        department: context.department,
        status: context.status,
        title: context.title,
        description: context.description
      },
      evidence_manifest: validAll.map(({ base64Data, ...meta }) => meta)
    };

    const result = await this.adapter.generate({
      prompt: `<complaint_context>\n${JSON.stringify(promptPayload, null, 2)}\n</complaint_context>`,
      systemInstruction,
      maxOutputTokens: this.config.maxOutputTokens,
      mediaParts: validAll.map((f) => ({
        mimeType: f.mime_type,
        data: f.base64Data,
        sourceType: f.source_type,
        filename: f.original_filename
      })),
      jsonSchema: {
        type: 'OBJECT',
        properties: {
          summary: { type: 'STRING' },
          observed_details: { type: 'ARRAY', items: { type: 'STRING' } },
          relevance: { type: 'STRING' },
          missing_information: { type: 'ARRAY', items: { type: 'STRING' } },
          inconsistencies: { type: 'ARRAY', items: { type: 'STRING' } },
          limitations: { type: 'ARRAY', items: { type: 'STRING' } },
          confidence: {
            type: 'OBJECT',
            properties: {
              level: { type: 'STRING' },
              explanation: { type: 'STRING' }
            },
            required: ['level', 'explanation']
          },
          human_review_required: { type: 'BOOLEAN' },
          disclaimer: { type: 'STRING' }
        },
        required: [
          'summary',
          'observed_details',
          'relevance',
          'missing_information',
          'inconsistencies',
          'limitations',
          'confidence',
          'human_review_required',
          'disclaimer'
        ]
      }
    });

    let parsedJson;
    try {
      const cleaned = String(result.text || '')
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      parsedJson = JSON.parse(cleaned);
    } catch {
      throw new ApiError(502, 'Resolve AI returned malformed JSON evidence analysis.');
    }

    const validated = evidenceAnalysisResponseSchema.safeParse(parsedJson);
    if (!validated.success) {
      throw new ApiError(502, 'Resolve AI evidence analysis did not match required schema.');
    }

    return {
      abstained: false,
      ...validated.data,
      limitations: [
        ...validated.data.limitations,
        ...skippedAll.map((s) => `${s.original_filename}: ${s.reason}`)
      ],
      disclaimer: ADVISORY_DISCLAIMER,
      sources: sourcesSummary
    };
  }
}
