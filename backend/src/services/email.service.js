import nodemailer from 'nodemailer';
import { ApiError } from '../utils/errors.js';

export function loadEmailConfig(env = process.env) {
  const smtpHost = String(env.SMTP_HOST || '').trim();
  const smtpPort = Number(env.SMTP_PORT || 587) || 587;
  const smtpSecure =
    String(env.SMTP_SECURE || '').trim().toLowerCase() === 'true' || smtpPort === 465;
  const smtpUser = String(env.SMTP_USER || '').trim();
  const smtpPass = String(env.SMTP_PASS || '').trim();
  const smtpFrom = String(env.SMTP_FROM || env.EMAIL_FROM || smtpUser || '').trim();
  const resendApiKey = String(env.RESEND_API_KEY || '').trim();

  return {
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    from: smtpFrom,
    resendApiKey,
    smtpConfigured: Boolean(smtpHost && smtpUser && smtpPass && smtpFrom),
    resendConfigured: Boolean(resendApiKey && smtpFrom)
  };
}

export class EmailService {
  constructor({ config = loadEmailConfig(), transporter = null, fetchImpl = globalThis.fetch } = {}) {
    this.config = config;
    this.transporter = transporter;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return this.config.smtpConfigured || this.config.resendConfigured;
  }

  _getTransporter() {
    if (this.transporter) return this.transporter;
    if (!this.config.smtpConfigured) return null;
    this.transporter = nodemailer.createTransport({
      host: this.config.smtpHost,
      port: this.config.smtpPort,
      secure: this.config.smtpSecure,
      auth: {
        user: this.config.smtpUser,
        pass: this.config.smtpPass
      }
    });
    return this.transporter;
  }

  async sendExternalReferralEmail({
    to,
    complaintCode,
    complaintTitle,
    referralSummary,
    departmentName,
    portalUrl = null,
    referralId = null
  }) {
    const recipient = String(to || '').trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      throw ApiError.badRequest('A valid recipient email address is required.');
    }

    if (!this.isConfigured()) {
      throw new ApiError(
        503,
        'Backend email service is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM (or RESEND_API_KEY and EMAIL_FROM) in backend/.env.'
      );
    }

    const refLabel = complaintCode || `#${referralId || 'CRL'}`;
    const subject = `[Campus Resolve Ledger] External Referral (${refLabel}): ${complaintTitle || 'Complaint Notice'}`;
    const textLines = [
      `Campus Resolve Ledger — Official External Department Referral`,
      ``,
      `Complaint Reference ID: ${refLabel}`,
      `Subject / Title: ${complaintTitle || 'N/A'}`,
      `Referred To: ${departmentName || 'External Department'}`,
      referralId ? `CRL Referral ID: #${referralId}` : null,
      ``,
      `Complaint Summary:`,
      referralSummary || 'No summary provided.',
      ``,
      `Reason for Referral & Instructions for Further Action:`,
      `This complaint was reviewed by Faculty Admin and formally referred to ${departmentName || 'your department'} for departmental resolution.`,
      `Please review the summary above, take appropriate action, and reference ${refLabel} in any follow-up communication with Faculty Admin so CRL status remains up to date.`,
      portalUrl ? `Official Department Portal: ${portalUrl}` : null
    ].filter((line) => line !== null);

    const text = textLines.join('\n');
    const html = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.5; max-width: 640px;">
        <h2 style="color: #1e1b4b; margin-bottom: 8px;">Campus Resolve Ledger — External Department Referral</h2>
        <p><strong>Complaint Reference ID:</strong> ${refLabel}</p>
        <p><strong>Subject:</strong> ${String(complaintTitle || 'Complaint Notice').replace(/</g, '&lt;')}</p>
        <p><strong>Referred Department:</strong> ${String(departmentName || 'External Department').replace(/</g, '&lt;')}</p>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; margin: 12px 0;">
          <strong>Complaint Summary:</strong>
          <p style="margin: 6px 0 0;">${String(referralSummary || '').replace(/</g, '&lt;').replace(/\n/g, '<br/>')}</p>
        </div>
        <p><strong>Instructions for Further Action:</strong><br/>
        This complaint was reviewed by Faculty Admin and referred to ${String(departmentName || 'your department').replace(/</g, '&lt;')}. Please investigate and reference <strong>${refLabel}</strong> when updating Faculty Admin.</p>
        ${portalUrl ? `<p><strong>Department Portal:</strong> <a href="${String(portalUrl).replace(/"/g, '&quot;')}">${String(portalUrl).replace(/</g, '&lt;')}</a></p>` : ''}
      </div>
    `;

    const transporter = this._getTransporter();
    if (transporter) {
      try {
        const info = await transporter.sendMail({
          from: this.config.from,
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
          messageId: info.messageId,
          recipient,
          sentAt: new Date().toISOString()
        };
      } catch (err) {
        throw new ApiError(502, `Email delivery failed: ${err.message}`);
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
