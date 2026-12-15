import { z } from 'zod';
import pool from '../config/database.js';
import { ApiError } from '../utils/errors.js';
import { AuditService } from './audit.service.js';
import { NotificationService } from './notification.service.js';
import { JourneyTrackerService } from './journey-tracker.service.js';
import { isFacultyAdminRole, isSystemAdminRole } from '../utils/roles.js';
import { EmailService } from './email.service.js';
import { assertComplaintReadAccess } from '../utils/complaint-access.js';

export const upsertExternalDeptSchema = z
  .object({
    department_key: z.string().trim().min(2).max(60).regex(/^[a-z0-9_-]+$/i),
    department_name: z.string().trim().min(2).max(150),
    official_email: z.string().trim().email().max(191).optional().nullable(),
    portal_url: z.string().trim().url().max(500).optional().nullable(),
    description: z.string().trim().max(1000).optional().nullable(),
    is_active: z.boolean().optional().default(true)
  })
  .strict();

export const createReferralSchema = z
  .object({
    external_department_id: z.number().int().positive().optional().nullable(),
    department_type: z.enum(['exam', 'placement', 'external']).optional().nullable(),
    referral_summary: z.string().trim().min(10, 'Prepared summary must be at least 10 characters.').max(3000),
    email_recipient: z.string().trim().email().max(191).optional().nullable(),
    external_reference: z.string().trim().max(120).optional().nullable(),
    action_type: z.enum(['record_only', 'portal_opened', 'email_prepared', 'send_email']).optional().default('record_only')
  })
  .strict()
  .refine(
    (d) => Boolean(d.external_department_id || d.department_type),
    { message: 'Please select Exam Department, Placement Department, or External Department.' }
  );

export const updateReferralSchema = z
  .object({
    referral_status: z.enum(['referred', 'acknowledged', 'in_review', 'resolved_externally', 'returned']),
    latest_update: z.string().trim().min(3).max(2000),
    external_reference: z.string().trim().max(120).optional().nullable(),
    mark_email_sent: z.boolean().optional().default(false)
  })
  .strict();

export class ExternalRoutingService {
  constructor(dbPool = pool, emailService = new EmailService()) {
    this.dbPool = dbPool;
    this.emailService = emailService;
  }

  async listExternalDepartments({ includeInactive = false } = {}) {
    try {
      const [rows] = await this.dbPool.query(
        `SELECT * FROM external_departments ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY department_name ASC`
      );
      return rows || [];
    } catch {
      return [];
    }
  }

  async upsertExternalDepartment(payload, user, ipAddress = null) {
    if (!isSystemAdminRole(user?.role) && !isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only System Admin or Faculty Admin can configure external departments.');
    }
    const parsed = upsertExternalDeptSchema.parse(payload || {});
    const key = parsed.department_key.toLowerCase();

    const [existing] = await this.dbPool.query(
      'SELECT id FROM external_departments WHERE department_key = ? LIMIT 1',
      [key]
    );

    if (existing && existing.length > 0) {
      await this.dbPool.query(
        `UPDATE external_departments
         SET department_name = ?, official_email = ?, portal_url = ?, description = ?, is_active = ?, updated_by = ?
         WHERE id = ?`,
        [
          parsed.department_name,
          parsed.official_email || null,
          parsed.portal_url || null,
          parsed.description || null,
          parsed.is_active ? 1 : 0,
          user.id,
          existing[0].id
        ]
      );
      await AuditService.logEvent(this.dbPool, {
        actorUserId: user.id,
        entityType: 'external_department',
        entityId: existing[0].id,
        action: 'external_department_updated',
        newValues: { department_key: key, is_active: parsed.is_active },
        ipAddress
      });
      const [[updated]] = await this.dbPool.query('SELECT * FROM external_departments WHERE id = ?', [existing[0].id]);
      return updated;
    }

    const [ins] = await this.dbPool.query(
      `INSERT INTO external_departments
        (department_key, department_name, official_email, portal_url, description, is_active, created_by, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        key,
        parsed.department_name,
        parsed.official_email || null,
        parsed.portal_url || null,
        parsed.description || null,
        parsed.is_active ? 1 : 0,
        user.id,
        user.id
      ]
    );
    await AuditService.logEvent(this.dbPool, {
      actorUserId: user.id,
      entityType: 'external_department',
      entityId: ins.insertId,
      action: 'external_department_created',
      newValues: { department_key: key },
      ipAddress
    });
    const [[created]] = await this.dbPool.query('SELECT * FROM external_departments WHERE id = ?', [ins.insertId]);
    return created;
  }

  /**
   * Faculty Admin records an external referral (Exam / Placement) without closing the CRL complaint.
   */
  async createReferral(complaintId, payload, user, ipAddress = null) {
    if (!isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only Faculty Admin can initiate external department referrals.');
    }
    const parsed = createReferralSchema.parse(payload || {});

    const result = await this._recordReferralCore(complaintId, parsed, user, ipAddress);

    let emailDelivery = null;
    if (parsed.action_type === 'send_email') {
      const targetEmail = parsed.email_recipient || result.officialEmail;
      try {
        const sent = await this.sendReferralEmail(
          result.id,
          { recipient_email: targetEmail },
          user,
          ipAddress
        );
        emailDelivery = { sent: true, ...sent };
      } catch (emailErr) {
        emailDelivery = { sent: false, error: emailErr.message };
      }
    }

    return {
      ...result,
      ...(emailDelivery ? { emailDelivery } : {})
    };
  }

  async _recordReferralCore(complaintId, parsed, user, ipAddress = null) {
    const conn = await this.dbPool.getConnection();
    let result;
    try {
      await conn.beginTransaction();

      const [compRows] = await conn.query('SELECT * FROM complaints WHERE id = ? FOR UPDATE', [complaintId]);
      const complaint = compRows?.[0];
      if (!complaint) throw ApiError.notFound('Complaint not found.');

      let extDept = null;
      if (parsed.external_department_id) {
        const [deptRows] = await conn.query(
          'SELECT * FROM external_departments WHERE id = ? AND is_active = 1 LIMIT 1',
          [parsed.external_department_id]
        );
        extDept = deptRows?.[0] || null;
      } else if (parsed.department_type) {
        const typeKey = parsed.department_type;
        const typeLabels = {
          exam: 'Exam Department',
          placement: 'Placement Department',
          external: 'External Department'
        };
        const [deptRows] = await conn.query(
          'SELECT * FROM external_departments WHERE department_key = ? LIMIT 1',
          [typeKey]
        );
        if (deptRows && deptRows.length > 0) {
          extDept = deptRows[0];
        } else {
          const [insDept] = await conn.query(
            `INSERT INTO external_departments
              (department_key, department_name, official_email, portal_url, is_active, created_by, updated_by)
             VALUES (?, ?, ?, NULL, 1, ?, ?)`,
            [typeKey, typeLabels[typeKey] || 'External Department', parsed.email_recipient || null, user.id, user.id]
          );
          extDept = {
            id: insDept.insertId,
            department_key: typeKey,
            department_name: typeLabels[typeKey] || 'External Department',
            official_email: parsed.email_recipient || null,
            portal_url: null
          };
        }
      }

      if (!extDept) {
        throw ApiError.badRequest('Selected external department is not configured or is inactive.');
      }

      // Redact confidential reporter details from summary if complaint is confidential
      const safeSummary = complaint.is_confidential
        ? `[Confidential Complaint ${complaint.complaint_code}] ${parsed.referral_summary}`
        : parsed.referral_summary;

      const [ins] = await conn.query(
        `INSERT INTO external_referrals
          (complaint_id, external_department_id, referred_by, referral_summary, referral_status, portal_opened_at, email_prepared_at, email_recipient, external_reference, latest_update)
         VALUES (?, ?, ?, ?, 'referred', ?, ?, ?, ?, ?)`,
        [
          complaintId,
          extDept.id,
          user.id,
          safeSummary,
          parsed.action_type === 'portal_opened' ? new Date() : null,
          parsed.action_type === 'email_prepared' ? new Date() : null,
          parsed.email_recipient || extDept.official_email || null,
          parsed.external_reference || null,
          `Referred to ${extDept.department_name} by Faculty Admin.`
        ]
      );

      // Keep original complaint open & traceable (never silently close)
      await conn.query(
        `INSERT INTO complaint_status_history (complaint_id, previous_status, new_status, changed_by, remarks)
         VALUES (?, ?, ?, ?, ?)`,
        [
          complaintId,
          complaint.status,
          complaint.status,
          user.id,
          `External Referral recorded to ${extDept.department_name} (Status: referred)`
        ]
      );

      await JourneyTrackerService.recordTransition(conn, {
        complaintId,
        previousStatus: complaint.status,
        newStatus: complaint.status,
        previousOwnerId: user.id,
        newOwnerId: user.id,
        performedBy: user.id,
        reason: `Referred to external department: ${extDept.department_name}`,
        stageKey: 'faculty_admin_verification'
      });

      await AuditService.logEvent(conn, {
        actorUserId: user.id,
        entityType: 'external_referral',
        entityId: ins.insertId,
        action: 'external_referral_created',
        newValues: {
          complaint_id: complaintId,
          external_department_id: extDept.id,
          department_name: extDept.department_name
        },
        ipAddress
      });

      await conn.commit();
      result = {
        id: ins.insertId,
        complaintId,
        complaintCode: complaint.complaint_code,
        complaintTitle: complaint.title,
        externalDepartmentId: extDept.id,
        departmentName: extDept.department_name,
        officialEmail: parsed.email_recipient || extDept.official_email || null,
        portalUrl: extDept.portal_url,
        referralStatus: 'referred',
        complaintStatus: complaint.status,
        reporterUserId: complaint.reporter_user_id || complaint.student_id
      };
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }

    await NotificationService.createNotification({
      recipient_user_id: result.reporterUserId,
      complaint_id: complaintId,
      notification_type: 'external_referral_recorded',
      title: `Complaint Referred to ${result.departmentName}`,
      message: `Your complaint ${result.complaintCode || `#${complaintId}`} was referred to ${result.departmentName} and remains tracked in CRL.`
    }, null, this.dbPool).catch(() => {});

    return result;
  }

  async sendReferralEmail(referralId, payload = {}, user, ipAddress = null) {
    if (!isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only Faculty Admin can send external referral emails.');
    }

    const [rows] = await this.dbPool.query(
      `SELECT er.*, c.complaint_code, c.title AS complaint_title,
              ed.department_name, ed.official_email AS dept_official_email, ed.portal_url
       FROM external_referrals er
       JOIN complaints c ON er.complaint_id = c.id
       JOIN external_departments ed ON er.external_department_id = ed.id
       WHERE er.id = ? LIMIT 1`,
      [referralId]
    );
    const ref = rows?.[0];
    if (!ref) throw ApiError.notFound('External referral not found.');

    const recipientEmail = String(
      payload?.recipient_email || ref.email_recipient || ref.dept_official_email || ''
    ).trim();

    if (!recipientEmail) {
      throw ApiError.badRequest('Recipient email address is required before sending.');
    }

    // Prevent accidental duplicate emails to the same recipient for an already-sent referral
    if (
      ref.email_sent_at &&
      !payload?.force_resend &&
      String(ref.email_recipient || '').trim().toLowerCase() === recipientEmail.toLowerCase()
    ) {
      throw ApiError.conflict(
        `Referral email was already accepted for delivery to ${recipientEmail}.`
      );
    }

    try {
      const delivery = await this.emailService.sendExternalReferralEmail({
        to: recipientEmail,
        complaintCode: ref.complaint_code,
        complaintTitle: ref.complaint_title,
        referralSummary: ref.referral_summary,
        departmentName: ref.department_name,
        referralReason: `Referred to ${ref.department_name} by Faculty Admin for departmental action.`,
        referralDate: ref.created_at || new Date().toISOString(),
        portalUrl: ref.portal_url,
        referralId: ref.id
      });

      await this.dbPool.query(
        `UPDATE external_referrals
         SET email_recipient = ?,
             email_sent_at = CURRENT_TIMESTAMP,
             latest_update = ?
         WHERE id = ?`,
        [
          recipientEmail,
          `Referral email accepted by mail server for ${recipientEmail} (Message ID: ${delivery.messageId}).`,
          referralId
        ]
      );

      await AuditService.logEvent(this.dbPool, {
        actorUserId: user.id,
        entityType: 'external_referral',
        entityId: referralId,
        action: 'external_referral_email_sent',
        newValues: { recipient: recipientEmail, provider: delivery.provider, message_id: delivery.messageId },
        ipAddress
      });

      return {
        referralId,
        complaintId: ref.complaint_id,
        ...delivery
      };
    } catch (err) {
      await AuditService.logEvent(this.dbPool, {
        actorUserId: user.id,
        entityType: 'external_referral',
        entityId: referralId,
        action: 'external_referral_email_failed',
        newValues: { recipient: recipientEmail, error: err.message },
        ipAddress
      }).catch(() => {});
      throw err;
    }
  }

  async updateReferralStatus(referralId, payload, user, ipAddress = null) {
    if (!isFacultyAdminRole(user?.role)) {
      throw ApiError.forbidden('Only Faculty Admin can update external referral status.');
    }
    const parsed = updateReferralSchema.parse(payload || {});

    const [rows] = await this.dbPool.query('SELECT * FROM external_referrals WHERE id = ? LIMIT 1', [referralId]);
    const ref = rows?.[0];
    if (!ref) throw ApiError.notFound('External referral not found.');

    await this.dbPool.query(
      `UPDATE external_referrals
       SET referral_status = ?,
           latest_update = ?,
           external_reference = COALESCE(?, external_reference),
           email_sent_at = CASE WHEN ? = 1 THEN CURRENT_TIMESTAMP ELSE email_sent_at END
       WHERE id = ?`,
      [
        parsed.referral_status,
        parsed.latest_update,
        parsed.external_reference || null,
        parsed.mark_email_sent ? 1 : 0,
        referralId
      ]
    );

    await AuditService.logEvent(this.dbPool, {
      actorUserId: user.id,
      entityType: 'external_referral',
      entityId: referralId,
      action: 'external_referral_updated',
      oldValues: { referral_status: ref.referral_status },
      newValues: { referral_status: parsed.referral_status, latest_update: parsed.latest_update },
      ipAddress
    });

    const [[updated]] = await this.dbPool.query('SELECT * FROM external_referrals WHERE id = ?', [referralId]);
    return updated;
  }

  async listReferralsForComplaint(complaintId, user) {
    await assertComplaintReadAccess(this.dbPool, complaintId, user);
    try {
      const [rows] = await this.dbPool.query(
        `SELECT er.*, ed.department_name, ed.department_key, ed.official_email, ed.portal_url,
                u.full_name AS referred_by_name
         FROM external_referrals er
         JOIN external_departments ed ON er.external_department_id = ed.id
         LEFT JOIN users u ON er.referred_by = u.id
         WHERE er.complaint_id = ?
         ORDER BY er.created_at DESC`,
        [complaintId]
      );
      return rows || [];
    } catch {
      return [];
    }
  }
}
