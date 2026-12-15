import nodemailer from 'nodemailer';
import { ApiError } from '../utils/errors.js';

function parseBooleanFlag(raw, defaultValue = true) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return defaultValue;
  return String(raw).trim().toLowerCase() === 'true';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function loadEmailConfig(env = process.env) {
  const emailEnabled = parseBooleanFlag(env.EMAIL_ENABLED, true);
  const smtpHost = String(env.EMAIL_HOST || env.SMTP_HOST || '').trim();
  const smtpPort = Number(env.EMAIL_PORT || env.SMTP_PORT || 587) || 587;
  const rawSecure = env.EMAIL_SECURE !== undefined && String(env.EMAIL_SECURE).trim() !== ''
    ? env.EMAIL_SECURE
    : env.SMTP_SECURE;
  const smtpSecure =
    String(rawSecure || '').trim().toLowerCase() === 'true' || smtpPort === 465;
  const smtpUser = String(env.EMAIL_USER || env.SMTP_USER || '').trim();
  const smtpPass = String(env.EMAIL_PASS || env.SMTP_PASS || '').trim();
  const smtpFrom = String(env.EMAIL_FROM || env.SMTP_FROM || smtpUser || '').trim();
  const replyTo = String(env.EMAIL_REPLY_TO || '').trim() || null;
  const resendApiKey = String(env.RESEND_API_KEY || '').trim();

  return {
    emailEnabled,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    from: smtpFrom,
    replyTo,
    resendApiKey,
    smtpConfigured: Boolean(emailEnabled && smtpHost && smtpUser && smtpPass && smtpFrom),
    resendConfigured: Boolean(emailEnabled && resendApiKey && smtpFrom)
  };
}

export class EmailService {
  constructor({ config = null, transporter = null, fetchImpl = globalThis.fetch } = {}) {
    this._explicitConfig = config;
    this.transporter = transporter;
    this.fetchImpl = fetchImpl;
  }

  get config() {
    return this._explicitConfig || loadEmailConfig(process.env);
  }

  isConfigured() {
    const cfg = this.config;
    return Boolean(cfg.emailEnabled !== false && (cfg.smtpConfigured || cfg.resendConfigured));
  }

  _getTransporter() {
    if (this.transporter) return this.transporter;
    const cfg = this.config;
    if (!cfg.smtpConfigured) return null;
    this.transporter = nodemailer.createTransport({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass
      }
    });
    return this.transporter;
  }

  async verifyConnection() {
    const cfg = this.config;
    if (cfg.emailEnabled === false) {
      throw new ApiError(503, 'Outbound email delivery is disabled (EMAIL_ENABLED=false).');
    }
    const transporter = this._getTransporter();
    if (!transporter || typeof transporter.verify !== 'function') {
      throw new ApiError(
        503,
        'Backend SMTP service is not configured. Set EMAIL_ENABLED, EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS, and EMAIL_FROM in backend/.env.'
      );
    }
    return transporter.verify();
  }

  _classifySmtpError(err) {
    const code = String(err?.code || '').toUpperCase();
    const responseCode = Number(err?.responseCode || 0);
    if (code === 'EAUTH' || responseCode === 535 || /auth|invalid login|username and password/i.test(err?.message || '')) {
      return 'SMTP authentication failed. Verify EMAIL_USER and Gmail App Password (EMAIL_PASS).';
    }
    if (['ECONNECTION', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED', 'ESOCKET'].includes(code)) {
      return 'Unable to connect to SMTP server. Verify EMAIL_HOST, EMAIL_PORT, EMAIL_SECURE, and network access.';
    }
    return err?.message || 'SMTP transport error.';
  }

  async sendExternalReferralEmail({
    to,
    complaintCode,
    complaintTitle,
    referralSummary,
    departmentName,
    referralReason = null,
    referralDate = null,
    portalUrl = null,
    referralId = null
  }) {
    const recipient = String(to || '').trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      throw ApiError.badRequest('A valid recipient email address is required.');
    }

    if (this.config.emailEnabled === false) {
      throw new ApiError(
        503,
        'Outbound email delivery is disabled. Set EMAIL_ENABLED=true in backend/.env.'
      );
    }

    if (!this.isConfigured()) {
      throw new ApiError(
        503,
        'Backend email service is not configured. Set EMAIL_HOST, EMAIL_PORT, EMAIL_USER, EMAIL_PASS, and EMAIL_FROM (or SMTP_* / RESEND_API_KEY) in backend/.env.'
      );
    }

    const refLabel = complaintCode || `#${referralId || 'CRL'}`;
    const deptLabel = departmentName || 'External Department';
    const formattedDate = referralDate
      ? new Date(referralDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const reasonText =
      referralReason ||
      `Reviewed by Faculty Admin and formally referred to ${deptLabel} for appropriate departmental action.`;
    const contactText = this.config.replyTo || this.config.from;
    const subject = `[Campus Resolve Ledger] External Referral (${refLabel}): ${complaintTitle || 'Complaint Notice'}`;
    const textLines = [
      `Campus Resolve Ledger — Official External Department Referral`,
      ``,
      `Complaint Reference ID: ${refLabel}`,
      `Subject: ${complaintTitle || 'N/A'}`,
      `Referral Department: ${deptLabel}`,
      `Date of Referral: ${formattedDate}`,
      referralId ? `CRL Referral ID: #${referralId}` : null,
      ``,
      `Relevant Complaint Description:`,
      referralSummary || 'No summary provided.',
      ``,
      `Referral Reason:`,
      reasonText,
      ``,
      `Instructions for Recipient:`,
      `Please review the complaint details above, take appropriate departmental action, and reference ${refLabel} in any follow-up communication so the Campus Resolve Ledger status stays updated.`,
      contactText ? `CRL Contact / Reply-To: ${contactText}` : null,
      portalUrl ? `Official Department Portal: ${portalUrl}` : null
    ].filter((line) => line !== null);

    const text = textLines.join('\n');
    const html = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.55; max-width: 640px;">
        <h2 style="color: #1e1b4b; margin-bottom: 10px;">Campus Resolve Ledger — External Department Referral</h2>
        <p style="margin: 4px 0;"><strong>Complaint Reference ID:</strong> ${escapeHtml(refLabel)}</p>
        <p style="margin: 4px 0;"><strong>Subject:</strong> ${escapeHtml(complaintTitle || 'Complaint Notice')}</p>
        <p style="margin: 4px 0;"><strong>Referral Department:</strong> ${escapeHtml(deptLabel)}</p>
        <p style="margin: 4px 0;"><strong>Date of Referral:</strong> ${escapeHtml(formattedDate)}</p>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin: 14px 0;">
          <strong>Relevant Complaint Description:</strong>
          <p style="margin: 6px 0 0;">${escapeHtml(referralSummary || 'No summary provided.').replace(/\n/g, '<br/>')}</p>
        </div>
        <p style="margin: 8px 0;"><strong>Referral Reason:</strong><br/>${escapeHtml(reasonText)}</p>
        <p style="margin: 8px 0;"><strong>Instructions for Recipient:</strong><br/>
        Please investigate this matter and reference <strong>${escapeHtml(refLabel)}</strong> when replying or updating Campus Resolve Ledger.</p>
        ${contactText ? `<p style="margin: 6px 0;"><strong>CRL Contact / Reply-To:</strong> ${escapeHtml(contactText)}</p>` : ''}
        ${portalUrl ? `<p style="margin: 6px 0;"><strong>Department Portal:</strong> <a href="${escapeHtml(portalUrl)}">${escapeHtml(portalUrl)}</a></p>` : ''}
      </div>
    `;

    const transporter = this._getTransporter();
    if (transporter) {
      try {
        const info = await transporter.sendMail({
          from: this.config.from,
          ...(this.config.replyTo ? { replyTo: this.config.replyTo } : {}),
          to: recipient,
          subject,
          text,
          html
        });
        const accepted = Array.isArray(info?.accepted) ? info.accepted.map((a) => String(a).toLowerCase()) : [];
        if (!info?.messageId || (accepted.length > 0 && !accepted.includes(recipient.toLowerCase()))) {
          throw new Error('SMTP server did not confirm recipient acceptance.');
        }
        return {
          provider: 'smtp',
          acceptedBySmtp: true,
          messageId: info.messageId,
          recipient,
          sentAt: new Date().toISOString()
        };
      } catch (err) {
        throw new ApiError(502, `Email delivery failed: ${this._classifySmtpError(err)}`);
      }
    }

    // Resend API fallback if configured instead of SMTP
    try {
      const response = await this.fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: this.config.from,
          to: [recipient],
          subject,
          text,
          html
        })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.id) {
        throw new Error(data?.message || `HTTP ${response.status}`);
      }
      return {
        provider: 'resend',
        messageId: data.id,
        recipient,
        sentAt: new Date().toISOString()
      };
    } catch (err) {
      throw new ApiError(502, `Email delivery failed: ${err.message}`);
    }
  }
}
